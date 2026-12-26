/** @file List routines a member may see using the projected records and current access. */
import { z } from 'zod';

import { memberAuthorisation } from '@opencrane/authz/members';
import { readActiveMember } from '@opencrane/people/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { conversationListCursor, ConversationListChanged } from '@opencrane/conversations/list-cursor';
import { RequiredMemberPermission, unavailableMemberCheck } from '@opencrane/people/member-permissions';

import { routineMetadataSchema } from './routine-read.ts';
import { pageFields, progressSchema, progressTimeoutMs, savedPosition } from './page-fields.ts';
import { PromiseState, RoutinePermission, evidenceTimeoutMs } from '../choices.ts';

const RoutineView = { Mine: 'mine', All: 'all' } as const;
const routineListUnavailable = 'Routine list unavailable';

/** Limit one page of the member’s own routines or all routines they may read. */
export const routineListQuery = z.strictObject({
  view: z.enum(RoutineView),
  ...pageFields,
});
const candidateSchema = routineMetadataSchema.extend({ position: savedPosition });
const candidateIdentitySchema = z.object({
  routineId: routineMetadataSchema.shape.routineId,
  position: candidateSchema.shape.position,
});
type ListQuery = z.infer<typeof routineListQuery>;
type RoutineAccess = Awaited<ReturnType<
  ReturnType<typeof memberAuthorisation>['loadRoutineAccess']>>;

type RoutineMetadata = z.infer<typeof routineMetadataSchema>;

/** A row keeps its identity without a definition. Server supplies the execution flag on read. */
type ListFields = Pick<RoutineMetadata, 'routineId' | 'executionAvailable'>;
type DefinitionFields = Omit<RoutineMetadata, keyof ListFields>;

/** Older routine records need an identity but may have no current definition. */
type RoutineRow = Pick<ListFields, 'routineId'> & {
  position: number | string;
} & { [Field in keyof DefinitionFields]: DefinitionFields[Field] | null };

/** Keep one candidate with the history loaded before its permission check. */
type PreparedCandidate = {
  candidate: z.infer<typeof candidateIdentitySchema>;
  record: RoutineRow;
  saved: RoutineAccess;
};

/** Read the position and rebuild generation of the routines projection. */
async function progress(options: GroupOptions, deadline: number)
{
  const queryOptions = { deadline };
  const result = await options.db.query(`SELECT sequence, generation FROM projection_checkpoints
    JOIN projection_generations USING (name) WHERE name = $1`, ['routines'], queryOptions);
  return progressSchema.parse(result.rows[0]);
}
/** Select the organisation and, for a personal list, the current owner. */
function listScope(silo: string, memberId: string, view: ListQuery['view'])
{
  if (view === RoutineView.Mine) {
    return { clause: "silo = $1 AND state #>> '{definition,definition,ownerId}' = $2",
      values: [silo, memberId] };
  }
  return { clause: 'silo = $1', values: [silo] };
}
/** Find the latest position in this view so a changed list invalidates its continuation. */
async function listPosition(options: GroupOptions, scope: ReturnType<typeof listScope>,
  deadline: number)
{
  const queryOptions = { deadline };
  const result = await options.db.query<Pick<RoutineRow, 'position'>>(`SELECT position FROM routines AS owned
    WHERE ${scope.clause}
    ORDER BY position DESC LIMIT 1`, scope.values, queryOptions);
  if (result.rows.length === 0)
    return 0;
  return savedPosition.parse(result.rows[0]?.['position']);
}

/** Load only the requested public fields and one extra row to detect another page. */
async function loadPage(options: GroupOptions, memberId: string, query: ListQuery, secret: string)
{
  const deadline = performance.now() + evidenceTimeoutMs;
  const queryOptions = { deadline };
  // Use the shared position only to check projection progress, never to bind a continuation.
  const requiredPosition = await options.store.head('routine-*', deadline);
  const before = await progress(options, deadline);
  if (before.sequence < requiredPosition)
    throw new Error(routineListUnavailable);
  const scope = listScope(options.silo, memberId, query.view);
  const position = await listPosition(options, scope, deadline);
  const identity = ['routine-list', options.silo, memberId, query.view, query.limit, position];
  const cursor = conversationListCursor(secret, identity, query.continuation);
  let after = 0;
  if (query.continuation !== undefined) {
    if (cursor.before[0] !== before.generation)
      throw new ConversationListChanged();
    after = cursor.before[1];
  }
  // Select only public facts, including from JSON. Never fetch private definitions or run data.
  const result = await options.db.query<RoutineRow>(`SELECT routine_id AS "routineId", position,
    state #>> '{definition,definition,name}' AS name,
    state #>> '{definition,definition,ownerId}' AS "ownerId",
    state #>> '{definition,definition,assistantId}' AS "assistantId",
    state #>> '{definition,definition,payingGroupId}' AS "payingGroupId",
    state ->> 'status' AS status,
    state #> '{definition,definitionRevision}' AS "definitionRevision",
    state #> '{definition,scheduleRevision}' AS "scheduleRevision",
    state #> '{definition,controlRevision}' AS "controlRevision",
    state #> '{definition,next}' AS next
    FROM routines WHERE ${scope.clause}
      AND position > $${scope.values.length + 1}
      ORDER BY position LIMIT $${scope.values.length + 2}`,
  [...scope.values, after, query.limit + 1], queryOptions);
  return { records: result.rows, cursor, position, scope, ...before };
}

/** Omit refused entries and reject permitted records that lag behind their history. */
async function readableMetadata(record: RoutineRow,
  saved: RoutineAccess, loaded: PromiseSettledResult<number>, checkpoint: number)
{
  const permission = await saved.check(RoutinePermission.ReadMetadata);
  if (permission.status === unavailableMemberCheck)
    throw new Error(routineListUnavailable);
  const savedOwner = saved.state?.definition?.definition.ownerId;
  if (savedOwner !== undefined && savedOwner !== record['ownerId']) {
    throw new ConversationListChanged();
  }
  if (!permission.allowed || savedOwner === undefined)
    return undefined;
  // Require modern metadata only for permitted readers. Legacy routines grant no read access.
  const publicRecord = { ...record, executionAvailable: false };
  const candidate = candidateSchema.parse(publicRecord);
  if (loaded.status === PromiseState.Rejected)
    throw new Error(routineListUnavailable);
  const latest = saved.rows.at(-1)?.sequence;
  // Compare with loaded history: a duplicate outcome need not update the projected row.
  if (latest === undefined || latest > checkpoint || loaded.value !== latest) {
    throw new ConversationListChanged();
  }
  const { position: _position, ...metadata } = candidate;
  return metadata;
}

/** Check each candidate against current access before giving the member a continuation. */
async function authorisedPage(options: GroupOptions, memberId: string,
  query: ListQuery, secret: string)
{
  const page = await loadPage(options, memberId, query, secret);
  const candidates = page.records.slice(0, query.limit);
  const rows: z.infer<typeof routineMetadataSchema>[] = [];
  const auth = memberAuthorisation(options.binding, options.store);
  const prepared: PreparedCandidate[] = [];
  for (const record of candidates) {
    const candidate = candidateIdentitySchema.parse(record);
    const saved = await auth.loadRoutineAccess(memberId, candidate.routineId);
    const preparedCandidate = { candidate, record, saved };
    prepared.push(preparedCandidate);
  }
  // Finish loading before permission checks. Use only the selected owner’s position for mine.
  const deadline = performance.now() + progressTimeoutMs;
  const current = await progress(options, deadline);
  const latestPosition = await listPosition(options, page.scope, deadline);
  if (current.generation !== page.generation || latestPosition !== page.position) {
    throw new ConversationListChanged();
  }
  const positions: PromiseSettledResult<number>[] = [];
  for (const { candidate } of prepared) {
    const loading = options.store.head(`routine-${candidate.routineId}`, deadline);
    const [loaded] = await Promise.allSettled([loading]);
    positions.push(loaded);
  }
  for (const [index, { record, saved }] of prepared.entries()) {
    const metadata = await readableMetadata(record, saved,
      positions[index]!, page.sequence);
    if (metadata)
      rows.push(metadata);
  }
  let next: string | null = null;
  if (page.records.length > query.limit) {
    next = page.cursor.next([page.generation, prepared.at(-1)!.candidate.position]);
  }
  const complete = next === null && rows.length === candidates.length;
  return { rows, next, complete, sequence: page.position, generation: page.generation,
    executionAvailable: false as const };
}

/** Return one page of metadata for the requested view and indicate whether it is complete. */
export async function readRoutineList(options: GroupOptions, memberId: string,
  query: ListQuery, secret: string)
{
  const loading = authorisedPage(options, memberId, query, secret);
  const [loaded] = await Promise.allSettled([loading]);
  // Check saved membership after all loading, including failures and empty candidate pages.
  let requiredRole: RequiredMemberPermission = RequiredMemberPermission.Member;
  if (query.view === RoutineView.All)
    requiredRole = RequiredMemberPermission.Admin;
  await readActiveMember(options.store, options.binding, memberId, requiredRole);
  if (loaded.status === PromiseState.Rejected)
    throw loaded.reason;
  return loaded.value;
}

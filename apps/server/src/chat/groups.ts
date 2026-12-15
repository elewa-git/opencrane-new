import { z } from 'zod';
import { accountResponseSchema, memberGroupLimit, type AccountResponse } from '@opencrane/protocol';
import { memberAuthorisation } from '@opencrane/authz';
import { AuthorityApplying } from '@opencrane/models';
import { getEventDefinition, chatIdSchema } from '@opencrane/events';
import { readStreamSummary, WrongSiloError, type StoredEvent, type SummaryKind }
  from '@opencrane/event-store';
import { activeChatMember, ChatRefused, isChatRefused, type ChatOptions } from './access.ts';
import { ChatConflict } from './commands.ts';

export class GroupSnapshotTooLarge extends ChatConflict {}

const querySchema = z.object({
  q: z.string().trim().max(100).default(''),
  after: chatIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
type AccountGroup = AccountResponse['groups'][number];
type GroupJoin = { eventId: string; source: AccountGroup['membershipSource'] };
const membershipSource = accountResponseSchema.shape.groups.element.shape.membershipSource;
const groupData = z.object({ teamId: chatIdSchema, name: z.string().optional(),
  memberId: chatIdSchema.optional(), membershipSource: membershipSource.optional() });

type GroupFacts = {
  groupId: string | undefined; name: string | undefined; joins: Map<string, GroupJoin>;
};
/** Start at the first saved group event when there is no cached group. */
function emptyGroup(): GroupFacts {
  return { groupId: undefined, name: undefined, joins: new Map() };
}
/** Keep the latest join and its source until a removal replaces it. */
function addGroup(facts: GroupFacts, row: StoredEvent) {
  getEventDefinition(row.event.type)!.dataSchema.parse(row.event.data);
  const data = groupData.parse(row.event.data);
  if (row.event.subject !== `team-${data.teamId}`) throw new Error('Group history mismatch');
  if (facts.groupId && facts.groupId !== data.teamId) throw new Error('Group history mismatch');
  facts.groupId = data.teamId;
  if (row.event.type === 'team.created') facts.name = data.name;
  if (row.event.type === 'team.member_added' && data.memberId) {
    const join = { eventId: row.event.id, source: data.membershipSource ?? 'local' } as const;
    facts.joins.set(data.memberId, join);
  }
  if (row.event.type === 'team.member_removed' && data.memberId) facts.joins.delete(data.memberId);
}
function groupSize(facts: GroupFacts) {
  return facts.joins.size;
}
const groupKind: SummaryKind<GroupFacts> = {
  name: 'chat-group', keep: 64, empty: emptyGroup, add: addGroup,
  budget: { limit: 8192, size: groupSize },
};

export function hasSavedGroupMember(options: Pick<ChatOptions, 'store' | 'silo'>,
  groupId: string, memberId: string, deadline = Infinity) {
  function includesMember(facts: GroupFacts) {
    return facts.joins.has(memberId);
  }
  return readStreamSummary(options.store, options.silo, `team-${groupId}`, groupKind, deadline,
    includesMember);
}
/** Read the group's current saved state without opening another member's records. */
async function groupFacts(options: ChatOptions, groupId: string,
  deadline = performance.now() + 10_000) {
  /** Copy the facts so a later request cannot change this result. */
  function take(facts: GroupFacts, position: number) {
    if (facts.groupId && facts.groupId !== groupId) throw new Error('Group history mismatch');
    return { groupId, name: facts.name, joins: new Map(facts.joins), position };
  }
  try {
    return await readStreamSummary(options.store, options.silo, `team-${groupId}`,
      groupKind, deadline, take);
  } catch (error) {
    if (error instanceof WrongSiloError) throw new ChatRefused('Group refused');
    throw error;
  }
}

/** Require a saved membership and its applied permissions before creating a chat. */
async function ownGroup(options: ChatOptions, memberId: string,
  facts: Awaited<ReturnType<typeof groupFacts>>) {
  const join = facts.joins.get(memberId);
  if (!facts.name || !join) throw new ChatRefused('Group refused');
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.team(memberId, facts.groupId);
  if (permission.status === 'unavailable') throw new Error('IAM unavailable');
  if (!permission.allowed || !await auth.applied(join.eventId)) throw new ChatRefused('Group refused');
}

/** Read the own group candidates and their projection position from the same snapshot. */
async function projectedMemberGroups(options: ChatOptions, memberId: string, deadline: number) {
  const result = await options.db.query<{ sequence: string | number; group_id: string | null }>(
    `SELECT checkpoint.sequence, candidate.group_id
      FROM projection_checkpoints checkpoint
      LEFT JOIN LATERAL (
        SELECT group_id FROM group_members
        WHERE silo = $1 AND member_id = $2 ORDER BY group_id LIMIT $3
      ) candidate ON true
      WHERE checkpoint.name = 'groups'
      ORDER BY candidate.group_id`,
    [options.silo, memberId, memberGroupLimit + 1], { deadline });
  if (result.rows.length > memberGroupLimit) throw new Error('Member groups exceed read limit');
  const position = Number(result.rows[0]?.sequence);
  if (!Number.isSafeInteger(position) || position < 0) {
    throw new Error('Group projection position unavailable');
  }
  const ids = new Set<string>();
  for (const row of result.rows) {
    if (row.group_id !== null) ids.add(row.group_id);
  }
  return { position, ids };
}

type ProjectedGroups = Awaited<ReturnType<typeof projectedMemberGroups>>;

/** Detect any new own group that the projection is still applying. */
async function requireDiscoveredGroups(options: ChatOptions, memberId: string,
  projected: ProjectedGroups, deadline: number) {
  const through = await options.store.head('team-*', deadline);
  if (through <= projected.position) return;
  const from = projected.position + 1;
  const pending = new Set<string>();
  let last = projected.position;
  const rows = options.store.readStream('team-*', from, deadline, false, through);
  for await (const row of rows) {
    last = row.sequence;
    const event = row.event;
    if (event.silo !== options.silo) continue;
    const added = event.type === 'team.member_added';
    if (!added && event.type !== 'team.member_removed') continue;
    const data = groupData.parse(event.data);
    if (data.memberId !== memberId || projected.ids.has(data.teamId)) continue;
    if (added) pending.add(data.teamId);
    else pending.delete(data.teamId);
  }
  if (last !== through) throw new Error('Group projection catch-up read incomplete');
  if (pending.size) throw new AuthorityApplying('Group membership is still being applied');
}

/** List group names and membership sources visible to the signed-in member. */
export async function savedMemberGroups(options: ChatOptions, memberId: string) {
  const deadline = performance.now() + 10_000;
  const projected = await projectedMemberGroups(options, memberId, deadline);
  await requireDiscoveredGroups(options, memberId, projected, deadline);
  const groups: AccountGroup[] = [];
  for (const groupId of projected.ids) {
    const facts = await groupFacts(options, groupId, deadline);
    const join = facts.joins.get(memberId);
    if (!join) continue;
    if (!facts.name) throw new Error('Group name unavailable');
    groups.push({ name: facts.name, membershipSource: join.source });
  }
  return groups;
}

/** List the member's group choices for creating a chat. */
export async function chatGroups(options: ChatOptions, memberId: string, query: unknown) {
  const input = querySchema.parse(query);
  const candidates = await options.db.query<{ group_id: string }>(
    `SELECT g.group_id FROM groups g JOIN group_members m
      ON m.silo = g.silo AND m.group_id = g.group_id
      WHERE g.silo = $1 AND m.member_id = $2 AND g.group_id > $3
      AND ($4 = '' OR strpos(lower(g.name), lower($4)) > 0)
      ORDER BY g.group_id LIMIT $5`,
    [options.silo, memberId, input.after ?? '', input.q, input.limit + 1]);
  const page = candidates.rows.slice(0, input.limit);
  const rows = [];
  for (const candidate of page) {
    try {
      const facts = await groupFacts(options, candidate.group_id);
      await ownGroup(options, memberId, facts);
      rows.push({ groupId: facts.groupId, name: facts.name });
    } catch (error) {
      if (!isChatRefused(error)) throw error;
    }
  }
  let next: string | null = null;
  if (candidates.rows.length > input.limit) next = page.at(-1)?.group_id ?? null;
  return { rows, next };
}

export async function chatGroupSnapshot(options: ChatOptions, memberId: string, groupId: string) {
  const facts = await groupFacts(options, groupId);
  await ownGroup(options, memberId, facts);
  const candidates = await options.db.query<{ memberId: string; displayName: string | null }>(
    `SELECT member_id AS "memberId", display_name AS "displayName" FROM members
      WHERE silo = $1 AND member_id = ANY($2::text[]) ORDER BY member_id`,
    [options.silo, [...facts.joins.keys()]]);
  const names = new Map<string, string | null>();
  for (const candidate of candidates.rows) names.set(candidate.memberId, candidate.displayName);
  const members = [];
  const ids = [...facts.joins.keys()].sort();
  for (const memberId of ids) {
    try {
      await activeChatMember(options, memberId);
      members.push({ memberId, displayName: names.get(memberId) ?? null });
    } catch (error) {
      if (!isChatRefused(error)) throw error;
    }
    if (members.length > 97) {
      throw new GroupSnapshotTooLarge('Select colleagues instead; the group has more than 97 people');
    }
  }
  return { groupId, name: facts.name, position: facts.position, members };
}

export async function reviewedGroup(options: ChatOptions, memberId: string,
  input: { groupId?: string | undefined; groupSnapshotPosition?: number | undefined;
    participantIds: string[] }) {
  if (!input.groupId) return;
  const snapshot = await chatGroupSnapshot(options, memberId, input.groupId);
  function memberIdFor(member: (typeof snapshot.members)[number]) {
    return member.memberId;
  }
  const ids = snapshot.members.map(memberIdFor);
  const reviewedIds = [...input.participantIds].sort();
  if (snapshot.position !== input.groupSnapshotPosition ||
      JSON.stringify(ids) !== JSON.stringify(reviewedIds)) {
    throw new ChatConflict('Group changed; review its members again');
  }
  return snapshot;
}

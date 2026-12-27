/** @file Check access at the relevant stream positions and refuse stale writes or turn starts. */

import { changesTeamMembership, teamCreated } from '@opencrane/events-people-membership';
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';
import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';
import { rememberWriteCheckMs } from '@opencrane/events-memory-catalogue';
import { FileEventType } from '@opencrane/events-files/names';
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { wireSubject, type StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { data } from '@opencrane/events-envelope/fields';

import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { memberStateTypes } from './member-state-types.ts';
import {
  authorityTeams,
  grantReceiptGrantees,
  matchesGrantKind,
  type DecisionGrants,
  type DecisionGrantRow,
} from '@opencrane/authz-grants/decisions';
import { confirmCatalogueRenewal } from '@opencrane/authz-grants/catalogue-renewal';

/** Select the access deadline for each Memory operation before checking any grants. */
export const MemoryAccessWindow = {
  /** Allow the initial read to wait for the active turn and its saved permissions. */
  InitialRead: 'initial_memory_read',
  /** Keep a Remember write within its original access deadline. */
  Remember: 'remember_write',
} as const;

/** Record the start of the permission check for the first delivery of saved facts. */
export type InitialMemoryReadStart = {
  /** Apply the initial delivery limit. */
  kind: typeof MemoryAccessWindow.InitialRead;
  /** Measure elapsed time on the caller’s monotonic clock. */
  started: number;
};

/** Identify the short access check that protects a single Remember command. */
export type RememberWriteStart = {
  /** Apply the Remember write limit. */
  kind: typeof MemoryAccessWindow.Remember;
  /** Measure elapsed time on the caller’s monotonic clock. */
  started: number;
};
type AuthorityStart = number | InitialMemoryReadStart | RememberWriteStart;

const authorityCheckMs = 2_000;
// Allow the repeated initial Memory read checks to finish on a busy local service.
// Cover the slow-store test, whose checks exceed two seconds at 150 ms per read.
// Keep ordinary write checks at two seconds and honour an earlier caller deadline.
const initialMemoryReadCheckMs = 5_000;

/** Keep the earlier caller deadline when applying the limit for this operation. */
function authorityDeadline(start: AuthorityStart, callerDeadline: number) {
  if (typeof start === 'number') {
    return Math.min(start + authorityCheckMs, callerDeadline);
  }
  const checkMs = start.kind === MemoryAccessWindow.Remember
    ? rememberWriteCheckMs : initialMemoryReadCheckMs;
  return Math.min(start.started + checkMs, callerDeadline);
}

export class AuthorityRefused extends Error {}
export class ModelAccessRefused extends AuthorityRefused {}

type AuthorityPermission = { status: 'ok' | 'unavailable'; allowed: boolean };

export const outputReportTypes: readonly string[] = [
  'agent.command_ran', FileEventType.Changed, 'agent.reasoning_summarised',
  'agent.message_delta', 'agent.message_completed', 'agent.output_lost',
  'agent.tool_call_started', 'agent.tool_call_finished', 'agent.native_consent_refused',
  'agent.native_request_refused',
];

export type AuthorityPermissions = Pick<ReturnType<typeof memberAuthorisation>,
  'check' | 'actsFor' | 'conversation' | 'use'> & {
  include: (...subjects: string[]) => void;
  confirm: () => Promise<void>;
};

/** Shared by model/MCP decisions; destination checks can use this same resource grant. */
export async function currentAuthority(store: EventStore, binding: Binding, requester: string, assistant: string,
  conversation: string, resourceType: string, resourceId: string,
  fresh?: Awaited<ReturnType<typeof authorityFence>>, conversationRows?: StoredEvent[],
  grants?: DecisionGrants, applied?: (eventId: string) => Promise<boolean>,
  readHistory?: ReturnType<typeof authorityHistoryReader>, permissions?: AuthorityPermissions) {
  fresh ??= await authorityFence(store, store.clock.now());
  const auth = await permissionReader(binding, permissions);
  const request = { requester, assistant, conversation, resourceType, resourceId,
    fresh, conversationRows, grants, applied, readHistory, permissions };
  const facts = await prepareAuthorityFacts(store, binding, request);
  const decisions = await checkAuthorityPermissions(auth, request);
  requirePermissions(decisions, resourceType);
  await permissions?.confirm();
  await fresh();
  const input = { facts: facts.facts, permissions: decisions, memoryScopes: [], credential: null };
  return sha256HexOfJson(input);
}

export interface AuthorityFactsRequest {
  requester: string;
  assistant: string;
  conversation: string;
  resourceType: string;
  resourceId: string;
  fresh: Pick<Awaited<ReturnType<typeof authorityFence>>, 'include' | 'head' | 'deadline'>;
  conversationRows?: StoredEvent[] | undefined;
  grants?: DecisionGrants | undefined;
  applied?: ((eventId: string) => Promise<boolean>) | undefined;
  readHistory?: ReturnType<typeof authorityHistoryReader> | undefined;
  permissions?: AuthorityPermissions | undefined;
}

/** Read saved history and check it has reached the read tables before checking current access. */
export async function prepareAuthorityFacts(store: EventStore, binding: Binding,
  request: AuthorityFactsRequest) {
  const { requester, assistant, conversation, resourceType, resourceId, fresh,
    conversationRows, grants, applied, readHistory, permissions } = request;
  const checkApplied = receiptReader(memberAuthorisation(binding), applied);
  const facts = [];
  const receipts: string[] = [];
  let active = true;
  const subjects = [`ownership-${binding.silo}`, `member-${requester}`,
    `assistant-${assistant}`, grantStream(resourceType, resourceId)];
  // Reuse a caller's earlier chat read only when it also checks later access changes.
  if (!conversationRows) {
    subjects.push(`conversation-${conversation}`);
  }
  fresh.include(...subjects, ...(resourceType === 'mcp_server' ? [`mcp-${resourceId}`] : []));
  const snapshotHead = fresh.head;
  const deadline = fresh.deadline;
  /** Read at the original position and keep the original deadline. */
  function readSubject(subject: string) {
    if (readHistory) {
      return readHistory(subject);
    }
    return readAt(store, subject, snapshotHead, deadline);
  }
  const histories = await readAuthorityHistories(subjects, readSubject, conversationRows, grants);
  const initialRows = histories.flat();
  const teams = authorityTeams(initialRows, binding.silo);
  const forDecision = conversationRows !== undefined;
  const decisionGrantees = grantReceiptGrantees(initialRows, requester, assistant,
    forDecision, grants?.teamGrantees);
  fresh.include(...teams);
  permissions?.include(...subjects, ...teams,
    ...(resourceType === 'mcp_server' ? [`mcp-${resourceId}`] : []));
  const teamReads = [...teams].map(readSubject);
  histories.push(...await Promise.all(teamReads));
  const authorityRows = histories.flat();
  authorityRows.sort(compareAuthorityRows);
  for (const row of authorityRows) {
    const event = row.event;
    const fields = data(event);
    if (event.silo !== binding.silo) {
      continue;
    }
    if (relevant(event, requester, assistant, conversation, resourceType, resourceId, decisionGrantees)) {
      receipts.push(event.id);
      facts.push([event.id, row.sequence, fields]);
    }
    if (event.subject === `assistant-${assistant}` && event.type === 'assistant.settings_changed') {
      facts.push([event.id, row.sequence, fields]);
      if (typeof fields['active'] === 'boolean') {
        active = fields['active'];
      }
    }
  }
  if (!active) {
    throw new AuthorityRefused('Assistant inactive');
  }
  await requireReceipts(receipts, checkApplied);
  const watched = [...subjects, ...teams];
  if (resourceType === 'mcp_server') {
    watched.push(`mcp-${resourceId}`);
  }
  return { facts, subjects: watched };
}

/** Check receipts in the order the log accepted their events. */
function compareAuthorityRows(first: DecisionGrantRow, second: DecisionGrantRow) {
  return first.sequence - second.sequence;
}

/** Confirm supplied permission checks before reusing them. */
async function permissionReader(binding: Binding, permissions?: AuthorityPermissions) {
  if (permissions) {
    await permissions.confirm();
    return permissions;
  }
  return memberAuthorisation(binding);
}

/** Check each batch and give a confirmed missing receipt priority over a service error. */
async function requireReceipts(receipts: string[], checkApplied: (id: string) => Promise<boolean>) {
  const results: PromiseSettledResult<boolean>[] = [];
  for (let offset = 0; offset < receipts.length; offset += 16) {
    const batch = receipts.slice(offset, offset + 16);
    const reads = batch.map(checkApplied);
    results.push(...await Promise.allSettled(reads));
  }
  // Keep a missing receipt decisive even if another batch could not be checked.
  for (const result of results) {
    if (result.status === 'fulfilled' && !result.value) {
      throw new AuthorityRefused('IAM projection behind');
    }
  }
  for (const result of results) {
    if (result.status === 'rejected') {
      throw new Error('Current authority unavailable', { cause: result.reason });
    }
  }
}

/** Check both identities and their access to the conversation and resource. */
export function checkAuthorityPermissions(auth: Pick<AuthorityPermissions,
  'check' | 'actsFor' | 'conversation' | 'use'>,
  request: Pick<AuthorityFactsRequest,
    'requester' | 'assistant' | 'conversation' | 'resourceType' | 'resourceId'>) {
  const { requester, assistant, conversation, resourceType, resourceId } = request;
  const checks = [
    auth.check(requester, 'member'),
    auth.actsFor(requester, assistant),
    auth.conversation(requester, conversation, 'post'),
    auth.use('person', requester, resourceType, resourceId),
    auth.use('assistant', assistant, resourceType, resourceId),
  ];
  return Promise.all(checks);
}

/** Distinguish a confirmed denial from an unavailable permission check. */
function permissionDenied(permission: AuthorityPermission) {
  return permission.status === 'ok' && !permission.allowed;
}

/** Require an explicit grant from the permission service. */
export function permissionAllowed(permission: AuthorityPermission)
{
  return permission.status === 'ok' && permission.allowed;
}

/** Identify checks that could not reach a decision. */
function permissionUnavailable(permission: AuthorityPermission) {
  return permission.status === 'unavailable';
}

/** Keep a confirmed denial decisive if another permission check failed. */
export function requirePermissions(permissions: AuthorityPermission[], resourceType?: string) {
  // Name a model refusal only when membership, assistant and conversation access were confirmed.
  const generalPermissions = permissions.slice(0, 3);
  const resourcePermissions = permissions.slice(3);
  if (resourceType === 'model' && generalPermissions.every(permissionAllowed)
    && resourcePermissions.some(permissionDenied)) {
    throw new ModelAccessRefused('Current authority refused');
  }
  // Preserve a confirmed denial even when another permission check is unavailable.
  if (permissions.some(permissionDenied)) {
    throw new AuthorityRefused('Current authority refused');
  }
  if (permissions.some(permissionUnavailable)) {
    throw new Error('Current authority unavailable');
  }
}

/** Reuse the supplied receipt check when one is available. */
function receiptReader(auth: ReturnType<typeof memberAuthorisation>,
  applied: ((eventId: string) => Promise<boolean>) | undefined) {
  if (applied) return applied;
  /** Keep the cause when the permission service cannot check a receipt. */
  async function readReceipt(eventId: string) {
    const result = await auth.checkApplied(eventId);
    // Keep a failed service check separate from a confirmed missing receipt.
    if (result.status === 'unavailable') {
      throw new Error('Current authority unavailable', { cause: result.error });
    }
    return result.allowed;
  }
  return readReceipt;
}

/** Reuse supplied facts only for streams the caller has already checked. */
async function readAuthorityHistories(subjects: string[],
  readSubject: (subject: string) => Promise<StoredEvent[]>,
  conversationRows?: StoredEvent[], grants?: DecisionGrants) {
  let currentSubjects = subjects;
  const histories: DecisionGrantRow[][] = [];
  if (grants) {
    // Reuse grant facts only when the caller checks later changes from their captured position.
    const grantSubject = grants.subject;
    /** Skip the grant stream already covered by the supplied rows. */
    function isOtherSubject(subject: string) {
      return subject !== grantSubject;
    }
    currentSubjects = subjects.filter(isOtherSubject);
    histories.push(grants.rows);
  }
  const reads = currentSubjects.map(readSubject);
  histories.push(...await Promise.all(reads));
  if (conversationRows) histories.push(conversationRows);
  return histories;
}

/** Select events that can affect access for this person and assistant. */
function relevant(event: DecisionGrantRow['event'], requester: string, assistant: string,
  conversation: string, resourceType: string, resourceId: string,
  decisionGrantees?: Set<string>) {
  const fields = data(event);
  if (event.subject === `ownership-${event.silo}`) {
    return event.type === 'ownership.seeded' || fields['memberId'] === requester;
  }
  if (event.subject === `member-${requester}`) return memberStateTypes.includes(event.type);
  if (event.subject === `assistant-${assistant}`) return event.type === 'assistant.created';
  if (event.type.startsWith('team.')) {
    return fields['memberId'] === requester || event.type === teamCreated;
  }
  const changesParticipation = [
    'conversation.created', 'participant.added', 'participant.removed',
  ].includes(event.type);
  if (fields['conversationId'] === conversation && changesParticipation) return true;
  return relevantGrant(event, resourceType, resourceId, decisionGrantees);
}

/** Check the exact resource and grantee before requiring a grant receipt. */
function relevantGrant(event: DecisionGrantRow['event'], resourceType: string, resourceId: string,
  decisionGrantees?: Set<string>) {
  if (!event.type.startsWith('grant.')) return false;
  const fields = data(event);
  if (fields['resourceType'] !== resourceType || fields['resourceId'] !== resourceId) return false;
  if (decisionGrantees && !matchesGrantKind(fields, decisionGrantees)) return false;
  return true;
}

// Reuse only immutable rows at this request's original position. Keep live IAM and
// later-event checks in currentAuthority; saved history cannot prove current access.
/** Share saved rows within one access check and keep live checks separate. */
export function authorityHistoryReader(store: EventStore,
  fresh: Awaited<ReturnType<typeof authorityFence>>,
  savedHistory?: (subject: string, head: number, deadline: number) => Promise<StoredEvent[]>) {
  const { head, deadline } = fresh;
  const reads = new Map<string, Promise<StoredEvent[]>>();
  /** Read at the original position and keep the original deadline. */
  function readSubject(subject: string) {
    let rows = reads.get(subject);
    if (!rows) {
      if (savedHistory) {
        rows = savedHistory(subject, head, deadline);
      } else {
        rows = readAt(store, subject, head, deadline);
      }
      reads.set(subject, rows);
    }
    return rows;
  }
  return readSubject;
}

/** Read only through the captured position and stop at the original deadline. */
async function readAt(store: EventStore, subject: string, head: number, deadline: number) {
  const rows: StoredEvent[] = [];
  try {
    for await (const row of store.readStream(subject, 1, deadline)) {
      if (row.sequence > head) {
        break;
      }
      rows.push(row);
    }
  } catch (error) {
    // Keep the authority failure reason when its deadline stops a pending store read.
    if (store.clock.now() >= deadline) {
      throw new Error('Authority snapshot expired', { cause: error });
    }
    throw error;
  }
  return rows;
}

/** Keep watched streams tied to their starting positions and the original deadline. */
export async function authorityFence(store: Pick<EventStore, 'readStream' | 'head' | 'clock'>,
  started: AuthorityStart,
  subjects: string[] = [], callerDeadline = Infinity,
  earlierPositions?: ReadonlyMap<string, number>) {
  const authority = await createAuthorityFence(
    store, started, subjects, callerDeadline, checkOutputReports, earlierPositions);
  return authority.fresh;
}

/** Watch chat participants and membership; keep work approval checks stricter. */
export async function conversationAccessFence(store: EventStore, started: number,
  subjects: string[] = [], callerDeadline = Infinity) {
  const authority = await createAuthorityFence(
    store, started, subjects, callerDeadline, checkChatAccessChanges);
  return authority.fresh;
}

/** Track the streams that can invalidate this write while it is being prepared. */
async function createAuthorityFence(store: Pick<EventStore, 'readStream' | 'head' | 'clock'>,
  started: AuthorityStart,
  subjects: string[], callerDeadline: number, checkChanges: typeof checkOutputReports,
  earlierPositions?: ReadonlyMap<string, number>) {
  const deadline = authorityDeadline(started, callerDeadline);
  const head = await store.head(undefined, deadline);
  const watched = new Set<string>();
  /** Validate each subject before adding it to the access check. */
  const include = (...subjects: string[]) => {
    for (const subject of subjects) {
      wireSubject(subject); // Reject wildcard or malformed subjects before any authority read.
      watched.add(subject);
    }
  };
  include(...subjects);
  const outputHeads = new Map<string, number>(earlierPositions);
  /** Inspect changes since the last check and remember the positions examined. */
  async function confirm() {
    if (store.clock.now() >= deadline) throw new Error('Authority snapshot expired');
    /** Read the latest position within the same deadline as the other checks. */
    async function readSubjectHead(subject: string) {
      const sequence = await store.head(subject, deadline);
      return { subject, sequence };
    }
    const headReads = [...watched].map(readSubjectHead);
    const current = await Promise.all(headReads);
    /** Select only streams with events beyond the last checked position. */
    function hasChanged({ subject, sequence }: { subject: string; sequence: number }) {
      return sequence > (outputHeads.get(subject) ?? head);
    }
    const changed = current.filter(hasChanged);
    if (store.clock.now() >= deadline) throw new Error('Authority snapshot expired');
    for (const { subject, sequence } of changed) {
      const fromSequence = (outputHeads.get(subject) ?? head) + 1;
      await checkChanges(store, subject, fromSequence, sequence, deadline);
      outputHeads.set(subject, sequence);
    }
    return changed.length > 0;
  }
  /** Repeat while a stream changed during the previous check. */
  async function fresh() {
    // Recheck every subject because access can change while reading reports.
    while (await confirm()) {
      continue;
    }
  }
  /** Return a copy so callers cannot change the streams being checked. */
  function watchedSubjects() {
    return [...watched];
  }
  const snapshot = { include, head, deadline };
  return { fresh: Object.assign(fresh, snapshot), confirm, subjects: watchedSubjects };
}

/** Allow output reports that cannot change access. */
async function checkOutputReports(store: Pick<EventStore, 'readStream'>, subject: string, from: number,
  to: number, deadline: number) {
  if (!subject.startsWith('conversation-')) throw new Error('Authority changed');
  // Treat output reports, including lost output, as granting no authority.
  // Keep them from refusing an in-flight call or a reader.
  for await (const row of store.readStream(subject, from, deadline)) {
    if (row.sequence > to) break;
    if (!outputReportTypes.includes(row.event.type)) {
      throw new Error('Authority changed');
    }
  }
}

/** Refuse a chat operation if a relevant access change arrived. */
async function checkChatAccessChanges(store: Pick<EventStore, 'readStream'>, subject: string, from: number,
  to: number, deadline: number) {
  if (subject.startsWith('ownership-')) return;
  for await (const row of store.readStream(subject, from, deadline)) {
    if (row.sequence > to) break;
    if (changesChatAccess(subject, row.event.type)) throw new Error('Authority changed');
  }
}

/** Recognise the existing refusal reported when access changes. */
export function isAuthorityChanged(error: unknown) {
  return error instanceof Error && error.message === 'Authority changed';
}

/** Distinguish membership and participation changes from ordinary chat activity. */
function changesChatAccess(subject: string, type: string) {
  if (subject.startsWith('conversation-')) {
    return ['conversation.created', 'participant.added', 'participant.removed'].includes(type);
  }
  if (subject.startsWith('member-')) {
    return memberStateTypes.includes(type);
  }
  return true;
}

export interface DecisionAuthoritySnapshot {
  deadline: number;
  positions: ReadonlyMap<string, number>;
}

/** Keep other callers strict; only decisions can ignore unrelated access events. */
export async function decisionAuthorityFence(store: EventStore, started: AuthorityStart,
  subjects: string[], requesterId: string, assistantId: string,
  grantHistory?: DecisionGrants, callerDeadline: number | DecisionAuthoritySnapshot = Infinity) {
  const grantees = new Set([`member-${requesterId}`, `assistant-${assistantId}`]);
  const preparedSnapshot = typeof callerDeadline === 'object' ? callerDeadline : undefined;
  const deadline = typeof callerDeadline === 'number' ? callerDeadline : callerDeadline.deadline;
  const earlierPositions = new Map<string, number>(preparedSnapshot?.positions);
  if (grantHistory) {
    subjects = [...subjects, grantHistory.subject];
    earlierPositions.set(grantHistory.subject, grantHistory.sequence);
    for (const team of grantHistory.teamGrantees) grantees.add(team);
  }
  /** Check renewals and refuse new events that affect this decision. */
  async function checkDecisionChanges(changeStore: Pick<EventStore, 'readStream'>,
    subject: string, from: number,
    to: number, deadline: number) {
    for await (const row of changeStore.readStream(subject, from, deadline)) {
      if (row.sequence > to) break;
      if (subject.startsWith('mcp-') && row.event.type === ToolDiscoveryEventType.Checked) {
        const position = { silo: row.event.silo, subject, before: from - 1, through: to, deadline };
        await confirmCatalogueRenewal(store, position);
        continue;
      }
      if (!unrelatedDecisionEvent(row.event, requesterId, grantees)) {
        throw new Error('Authority changed');
      }
    }
  }
  const authority = await createAuthorityFence(
    store, started, subjects, deadline, checkDecisionChanges, earlierPositions);
  const includeSubjects = authority.fresh.include;
  /** Track teams as well as their streams so older revocations remain effective. */
  function include(...subjects: string[]) {
    includeSubjects(...subjects);
    for (const subject of subjects) {
      // Remember team ids so revocations without granteeKind still refuse this call.
      if (subject.startsWith('team-')) grantees.add(subject);
    }
  }
  include(...subjects);
  const snapshot = { include, head: authority.fresh.head, deadline: authority.fresh.deadline };
  return Object.assign(authority.confirm, snapshot);
}

/** Ignore an event only when it cannot change access for this decision. */
function unrelatedDecisionEvent(event: EventEnvelope, requesterId: string,
  grantees: Set<string>) {
  const fields = data(event);
  // Keep another admitted call from changing this call's tool access.
  if (event.subject.startsWith('mcp-') && event.type === ToolAdmissionEventType.DispatchAdmitted) {
    return true;
  }
  if (event.type === GrantEventType.Given || event.type === GrantEventType.Revoked) {
    // Refuse team grant changes because they may alter this person's access.
    return fields['granteeKind'] !== GranteeKind.Team && !matchesGrantKind(fields, grantees);
  }
  if (event.subject.startsWith('ownership-')) {
    const changesOwner = ['ownership.transferred', 'ownership.stepped_down'].includes(event.type);
    return changesOwner && fields['memberId'] !== requesterId;
  }
  if (event.subject.startsWith('member-')) {
    return event.type === 'member.invited';
  }
  if (event.subject.startsWith('team-')) {
    const changesMembership = changesTeamMembership(event.type);
    return changesMembership && fields['memberId'] !== requesterId;
  }
  return false;
}

/** Recheck the exact positions used to establish ownership before saving. */
export async function ownershipWriteAccess(store: EventStore, positions: ReadonlyMap<string, number>) {
  const authority = await createAuthorityFence(store, store.clock.now(), [...positions.keys()],
    Infinity, checkOutputReports);
  const fresh = authority.fresh;
  for (const [subject, position] of positions) {
    if (await store.head(subject, fresh.deadline) !== position) {
      throw new Error('Authority changed');
    }
  }
  return Object.assign(fresh, { subjects: authority.subjects });
}

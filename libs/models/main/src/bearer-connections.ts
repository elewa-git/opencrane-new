/** @file Validate personal connection changes and save references to staged credentials. */
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { appendConnection, requireSameConnectionEvent as requireSameEvent,
  requireConnectionEnabled } from '@opencrane/tools-credentials-profiles/append';
import type { ConnectionAccessCheck } from '@opencrane/tools-credentials-profiles/types';
import { stageMaterial } from '@opencrane/secrets/connection-stage-material';
import { reviewedIdentity, type identityEvidence } from './bearer-identity.ts';
import { sameSavedAccount } from '@opencrane/tools-credentials-profiles/account';
import { isDeepStrictEqual } from 'node:util';
import { refreshedOAuth, connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { z } from 'zod';
import type { Db } from '@opencrane/projections/db';
import { withConnectionStage } from '@opencrane/secrets/connection-stage-lock';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import { MemberRole } from '@opencrane/events-people-membership';
import {
  connectionOperationClosedDataSchema, ProfileControl, ProfileControlResult, ProfileEventType,
  ProfileReason,
} from '@opencrane/events-connections/profiles';
import {
  connectionOAuthStartedDataSchema, connectionOAuthExchangeClaimedDataSchema,
  connectionRefreshStartedDataSchema,
} from '@opencrane/events-connections/oauth';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { ConnectionStage } from '@opencrane/secrets/connection-custody-stage';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { activeMember, readActiveMember } from '@opencrane/people/member-authority';
import { connectionServer } from './connection-server.ts';

const id = recordIdSchema;
const commandSchema = z.strictObject({ action: z.enum(['create', 'rotate']),
  serverId: id, connectionId: id, profileId: id, changeRef: id,
  expectedSequence: z.int().nonnegative(), expectedGeneration: z.int().nonnegative(),
  appendUntil: z.int().positive() });
const savedSchema = connectionCreatedDataSchema.required({ activation: true });
const controlSchema = z.strictObject({
  action: z.enum(ProfileControl), userId: id, serverId: id, profileId: id,
  changeRef: id, expectedSequence: z.int().nonnegative(),
});
type Saved = z.infer<typeof savedSchema>;
type Command = z.infer<typeof commandSchema>;
type Verification = ReturnType<typeof identityEvidence> | undefined;
type Custody = Pick<ReturnType<typeof connectionCustody>, 'stage'> & {
  verifyIdentity?: (rows: StoredEvent[], material: string) => Promise<Verification>;
  confirmAccess?: ConnectionAccessCheck;
};
interface State {
  status: 'unavailable' | 'saved_unverified';
  sequence: number;
  data?: Saved;
  lastGeneration: number;
  closedOperations: string[];
  refreshAttempt?: StoredEvent;
  refreshClaim?: StoredEvent;
}

/** Rebuild references only. Saving material does not prove the upstream account's identity. */
export function foldConnection(rows: StoredEvent[]): State {
  const silo = rows[0]?.event.silo;
  let state: State = { status: 'unavailable', sequence: 0, lastGeneration: 0,
    closedOperations: [] };
  for (const row of rows) {
    const parsed = savedSchema.safeParse(row.event.data);
    const previous = state;
    state = { status: 'unavailable', sequence: row.sequence, lastGeneration: 0,
      closedOperations: [] };
    const refreshTypes = ['connection.refresh_started', 'connection.oauth_exchange_claimed'];
    if (refreshTypes.includes(row.event.type)) {
      state = applyRefreshRecord(previous, row, silo) ?? state;
      continue;
    }
    if (row.event.type === ProfileEventType.OperationClosed) {
      state = applyClosure(previous, row, silo) ?? state;
      continue;
    }
    if (!parsed.success) {
      continue;
    }
    const data = parsed.data;
    const activation = data.activation;
    if (!validIdentity(row, data, previous.sequence)) {
      continue;
    }
    const first = previous.sequence === 0 && activation.generation === 1 &&
      row.event.type === 'connection.created' && activation.reason === 'bearer_create';
    const oauth = savedOAuth(rows, row, data, previous, silo);
    if (oauth) {
      state = { ...state, data, lastGeneration: activation.generation };
      continue;
    }
    const replacement = replacesSaved(previous, row, data, silo);
    if (first || replacement) {
      state = { status: 'saved_unverified', sequence: row.sequence, data,
        lastGeneration: activation.generation, closedOperations: previous.closedOperations };
    }
  }
  return state;
}
function applyRefreshRecord(previous: State, row: StoredEvent, silo?: string) {
  if (row.event.type === 'connection.refresh_started') {
    return applyRefreshStart(previous, row, silo);
  }
  return applyRefreshClaim(previous, row, silo);
}
function applyRefreshClaim(previous: State, row: StoredEvent, silo?: string): State | undefined {
  const parsed = connectionOAuthExchangeClaimedDataSchema.safeParse(row.event.data);
  const saved = previous.data;
  const original = previous.refreshAttempt;
  if (!parsed.success || !saved || !original || previous.refreshClaim) {
    return undefined;
  }
  const attempt = connectionRefreshStartedDataSchema.parse(original.event.data);
  const claimId = connectionOperationId(row.event.silo, row.event.subject,
    `${attempt.attemptId}-exchange`);
  const data = parsed.data;
  const expected = { ...data, userId: saved.userId, serverId: saved.serverId,
    connectionId: saved.activation.connectionId, profile: saved.profile,
    purpose: 'refresh', attemptId: attempt.attemptId, secretRef: saved.secretRef,
    uid: saved.activation.uid, resourceVersion: saved.activation.resourceVersion,
    expectedSequence: original.sequence, appendUntil: Date.parse(row.event.time) + 60_000 };
  if (row.event.silo !== silo || row.event.id !== claimId || row.event.commandId !== claimId ||
      row.sequence <= previous.sequence || previous.sequence !== original.sequence ||
      !sameOAuthProfile(row, data, original, saved) || !isDeepStrictEqual(data, expected)) {
    return undefined;
  }
  return { ...previous, sequence: row.sequence, refreshClaim: row };
}
function applyRefreshStart(previous: State, row: StoredEvent, silo?: string): State | undefined {
  const parsed = connectionRefreshStartedDataSchema.safeParse(row.event.data);
  const saved = previous.data;
  const activation = saved?.activation;
  if (!parsed.success || !saved || activation?.reason !== 'oauth_confirmed' ||
      previous.refreshAttempt) {
    return undefined;
  }
  const data = parsed.data;
  const attemptId = connectionOperationId(row.event.silo, row.event.subject,
    `${row.event.commandId}-refresh`);
  if (!row.event.commandId || row.event.silo !== silo ||
      !sameOAuthProfile(row, data, row, saved) ||
      row.event.subject !== `connection-${saved.userId}-${saved.serverId}-${saved.profile}` ||
      row.event.id !== attemptId || data.attemptId !== attemptId ||
      row.sequence <= previous.sequence ||
      !matchesRefreshGeneration(data, activation, previous.sequence)) {
    return undefined;
  }
  return { ...previous, sequence: row.sequence, refreshAttempt: row };
}
function matchesRefreshGeneration(data: z.infer<typeof connectionRefreshStartedDataSchema>,
  activation: Extract<Saved['activation'], { reason: 'oauth_confirmed' }>, sequence: number) {
  return data.expectedSequence === sequence && data.generation === activation.generation &&
    data.configurationDigest === activation.configurationDigest &&
    isDeepStrictEqual(data.scopes, activation.account.scopes);
}
// Keep OAuth unavailable to bearer selection, rotation and release until their own checks exist.
function savedOAuth(rows: StoredEvent[], row: StoredEvent, data: Saved,
  previous: State, silo?: string) {
  if (row.event.type === 'connection.refreshed') {
    return refreshedOAuth(previous, row, data, silo);
  }
  const start = rows[0];
  const claim = rows[1];
  if (!start || !claim || rows[2] !== row || row.event.type !== 'connection.created' ||
      data.activation.reason !== 'oauth_confirmed' || data.activation.generation !== 1 ||
      start.event.type !== 'connection.oauth_started' ||
      claim.event.type !== 'connection.oauth_exchange_claimed') {
    return false;
  }
  const started = connectionOAuthStartedDataSchema.safeParse(start.event.data);
  const claimed = connectionOAuthExchangeClaimedDataSchema.safeParse(claim.event.data);
  if (!started.success || !claimed.success) {
    return false;
  }
  if (!sameOAuthProfile(start, started.data, row, data) ||
      !sameOAuthProfile(claim, claimed.data, row, data)) {
    return false;
  }
  return oauthOrder(start, claim, row, started.data, claimed.data, data);
}
function sameOAuthProfile(preceding: StoredEvent,
  fields: { userId: string; serverId: string; profile: string; connectionId: string },
  row: StoredEvent, data: Saved) {
  return preceding.event.silo === row.event.silo &&
    preceding.event.subject === row.event.subject &&
    preceding.event.source === 'opencrane-server' &&
    preceding.event.principal?.kind === 'human' && preceding.event.principal.id === data.userId &&
    fields.userId === data.userId && fields.serverId === data.serverId &&
    fields.profile === data.profile && fields.connectionId === data.activation.connectionId;
}
function oauthOrder(start: StoredEvent, claim: StoredEvent, row: StoredEvent,
  attempt: z.infer<typeof connectionOAuthStartedDataSchema>,
  exchange: z.infer<typeof connectionOAuthExchangeClaimedDataSchema>, data: Saved) {
  const claimId = connectionOperationId(row.event.silo, row.event.subject,
    `${attempt.attemptId}-exchange`);
  const resultId = connectionOperationId(row.event.silo, row.event.subject, `${claimId}-result`);
  const operationId = connectionOperationId(row.event.silo, row.event.subject, `${resultId}-confirm`);
  return exchange.purpose === 'consent' &&
    exchange.attemptId === attempt.attemptId && start.event.id === attempt.attemptId &&
    claim.event.id === claimId && claim.event.commandId === claimId &&
    exchange.expectedSequence === start.sequence && claim.sequence > start.sequence &&
    row.sequence > claim.sequence && data.activation.expectedSequence === claim.sequence &&
    data.activation.operationId === operationId && row.event.commandId === start.event.commandId &&
    row.event.source === 'opencrane-server' &&
    data.activation.appendUntil === attempt.appendUntil && exchange.appendUntil === attempt.appendUntil;
}
function applyClosure(previous: State, row: StoredEvent, silo?: string): State | undefined {
  const parsed = connectionOperationClosedDataSchema.safeParse(row.event.data);
  if (!parsed.success) {
    return undefined;
  }
  const data = parsed.data;
  const subject = `connection-${data.userId}-${data.serverId}-${data.profile}`;
  if (row.event.subject !== subject || row.event.silo !== silo ||
      row.event.principal?.kind !== 'system' || row.event.principal.id !== 'models' ||
      data.expectedSequence !== previous.sequence || row.sequence <= previous.sequence ||
      Date.parse(row.event.time) <= data.appendUntil ||
      data.generation !== previous.lastGeneration + 1) {
    return undefined;
  }
  if (previous.sequence !== 0 && previous.status !== 'saved_unverified') {
    return undefined;
  }
  if (!closureMatchesProfile(data, previous.data)) {
    return undefined;
  }
  if (previous.closedOperations.includes(data.operationId)) {
    return undefined;
  }
  // Reserve the name permanently: the private journal pins each generation's original UID.
  return { ...previous, sequence: row.sequence, lastGeneration: data.generation,
    closedOperations: [...previous.closedOperations, data.operationId] };
}
function closureMatchesProfile(data: z.infer<typeof connectionOperationClosedDataSchema>,
  previous?: Saved) {
  if (!previous) {
    return true;
  }
  return previous.userId === data.userId && previous.serverId === data.serverId &&
    previous.profile === data.profile && previous.activation.operationId !== data.operationId;
}
function validIdentity(row: StoredEvent, data: Saved, expectedSequence: number) {
  const subject = `connection-${data.userId}-${data.serverId}-${data.profile}`;
  return row.event.subject === subject && row.event.principal?.kind === 'human' &&
    row.event.principal.id === data.userId && data.activation.changedBy === data.userId &&
    data.activation.operationId === row.event.id &&
    data.activation.expectedSequence === expectedSequence;
}
function replacesSaved(previous: State, row: StoredEvent, data: Saved, silo?: string) {
  if (previous.status !== 'saved_unverified' || !previous.data) {
    return false;
  }
  return row.event.type === 'connection.refreshed' &&
    data.activation.reason === 'bearer_rotation' &&
    data.activation.generation === previous.lastGeneration + 1 &&
    !previous.closedOperations.includes(data.activation.operationId) &&
    sameBindings(previous.data, data) && row.event.silo === silo &&
    sameSavedAccount(previous.data.activation, data.activation);
}
function sameBindings(first: Saved, second: Saved) {
  return first.userId === second.userId && first.serverId === second.serverId &&
    first.profile === second.profile &&
    first.activation.connectionId === second.activation.connectionId &&
    first.activation.endpointDigest === second.activation.endpointDigest;
}
/** Read the published registration for a personal connection and keep its exact revision. */
export async function eligibleConnectionServer(
  store: EventStore,
  silo: string,
  input: Pick<Command, 'serverId' | 'connectionId'>,
)
{
  const rows = await history(store, `mcp-${input.serverId}`, silo, performance.now() + 10_000);
  const server = connectionServer(rows, input.connectionId);
  if (!server.available || server.endpointDigest === undefined) {
    throw new Error('Connection server unavailable');
  }
  return { sequence: server.sequence, endpointDigest: server.endpointDigest,
    expiresAt: server.expiresAt, rows };
}

type IdentityLookup = Pick<Command, 'serverId' | 'connectionId'> & {
  silo: string;
  memberId: string;
  sequence: number;
};

const unavailableIdentity = 'Identity check unavailable';

/** Let both peers recognise the same saved review without sending a destination. */
export async function identityTarget(store: EventStore, reference: IdentityLookup)
{
  const { silo, memberId, serverId, connectionId, sequence } = reference;
  const server = await eligibleConnectionServer(store, silo, reference);
  if (server.sequence !== sequence || !(Date.now() < server.expiresAt))
    throw new Error(unavailableIdentity);

  const review = reviewedIdentity(server.rows);
  if (!review || review.serverId !== serverId || review.sequence !== sequence)
    throw new Error(unavailableIdentity);

  const { toolName, toolRevision, catalogueRevision, locator } = review;
  const { endpointDigest, expiresAt } = server;
  const evidence = [
    silo, memberId, serverId, connectionId, sequence, endpointDigest, expiresAt,
    toolName, toolRevision, catalogueRevision,
  ];
  const reviewDigest = sha256HexOfJson(evidence);
  return { reviewDigest, locator, toolName, catalogueRevision, expiresAt };
}

function requireCurrent(state: State, input: Command) {
  if (input.expectedSequence !== state.sequence) {
    throw new Error('Connection conflict');
  }
  if (input.action === 'create') {
    if (state.sequence !== 0 || input.expectedGeneration !== 0) {
      throw new Error('Connection conflict');
    }
  } else if (state.status !== 'saved_unverified' ||
      input.expectedGeneration !== state.data?.activation.generation) {
    throw new Error('Connection conflict');
  }
}

/** Stage outside the append-only command, then check current access before saving a reference. */
export async function saveBearerConnection(store: EventStore, binding: Binding,
  memberId: string, custody: Custody, raw: Command, material: string, db: Pick<Db, 'lock'>) {
  const parsed = commandSchema.safeParse(raw);
  if (!parsed.success || !id.safeParse(memberId).success || typeof material !== 'string' ||
      Buffer.byteLength(material) === 0 || Buffer.byteLength(material) > 8192) {
    throw new Error('Connection input invalid');
  }
  const input = parsed.data;
  const profile = { siloId: binding.silo, userId: memberId,
    serverId: input.serverId, profileId: input.profileId };
  async function save() {
    return saveLocked(store, binding, memberId, custody, input, material);
  }
  return withConnectionStage(db, profile, save);
}
/** Verify the key under the profile lock and record its reference only while access holds. */
async function saveLocked(store: EventStore, binding: Binding, memberId: string,
  custody: Custody, input: Command, material: string) {
  const subject = `connection-${memberId}-${input.serverId}-${input.profileId}`;
  const rows = await history(store, subject, binding.silo, performance.now() + 10_000);
  const state = foldConnection(rows);
  const operationId = connectionOperationId(binding.silo, subject, input.changeRef);
  function originalOperation(row: StoredEvent) {
    return row.event.id === operationId;
  }
  const original = rows.find(originalOperation);
  if (state.closedOperations.includes(operationId)) {
    throw new Error('Connection conflict');
  }
  let expectedState = state;
  if (original) {
    const originalIndex = rows.indexOf(original);
    const precedingRows = rows.slice(0, originalIndex);
    expectedState = foldConnection(precedingRows);
  }
  requireCurrent(expectedState, input);
  const server = await eligibleConnectionServer(store, binding.silo, input);
  await readActiveMember(store, binding, memberId);
  await requireConnectionEnabled(store, memberId, input.serverId, performance.now() + 10_000);
  const stage: ConnectionStage = { siloId: binding.silo, userId: memberId,
    serverId: input.serverId, connectionId: input.connectionId, profileId: input.profileId,
    purpose: 'personal', generation: expectedState.lastGeneration + 1, operationId,
    expectedSequence: input.expectedSequence, appendUntil: input.appendUntil,
    endpointDigest: server.endpointDigest };
  let verification;
  if (custody.verifyIdentity) {
    verification = await custody.verifyIdentity(server.rows, material);
  }
  const identity = await stageMaterial(custody, stage, material);
  const reason = input.action === 'create' ? 'bearer_create' : 'bearer_rotation';
  const payload = { userId: memberId, serverId: input.serverId,
    profile: input.profileId, secretRef: `secret:${identity.reference}`,
    activation: { connectionId: input.connectionId, ownerKind: 'personal', purpose: 'personal',
      generation: stage.generation, uid: identity.uid, resourceVersion: identity.resourceVersion,
      endpointDigest: server.endpointDigest, operationId, changedBy: memberId,
      expectedSequence: input.expectedSequence, appendUntil: input.appendUntil, reason,
      ...(verification ? { verification } : {}) } };
  const checkedData = savedSchema.safeParse(payload);
  if (!checkedData.success) {
    throw new Error('Connection custody unavailable');
  }
  const data = checkedData.data;
  if (state.data && !sameBindings(state.data, data)) {
    throw new Error('Connection conflict');
  }
  const type = input.action === 'create' ? 'connection.created' : 'connection.refreshed';
  const event = serverEvent({ ...envelope(binding.silo, subject, type, data, operationId),
    commandId: input.changeRef,
    principal: { kind: 'human' as const, id: memberId } });
  const append = { input, event, server, original, confirmAccess: custody.confirmAccess };
  return appendConnection(store, binding, memberId, append);
}
/** Record invalidation only. Retain stored material until cleanup can prove deletion is safe. */
export async function changePersonalConnection(store: EventStore, binding: Binding,
  actorId: string, raw: z.input<typeof controlSchema>) {
  const parsed = controlSchema.safeParse(raw);
  if (!parsed.success || !id.safeParse(actorId).success) {
    throw new Error('Connection input invalid');
  }
  const input = parsed.data;
  const isRevoke = input.action === ProfileControl.Revoke;
  if (isRevoke && input.userId !== actorId) {
    throw new Error('Connection owner required');
  }
  const requiredRole = isRevoke ? MemberRole.Member : MemberRole.Admin;
  const profileSubject = `connection-${input.userId}-${input.serverId}-${input.profileId}`;
  const controlSubject = `connection-control-${input.userId}-${input.serverId}`;
  const subject = isRevoke ? profileSubject : controlSubject;
  const operationId = connectionOperationId(binding.silo, subject, input.changeRef);
  const loaded = await prepareControl(store, binding.silo, input, profileSubject, subject, operationId);
  const fields = { userId: input.userId, serverId: input.serverId,
    profile: input.profileId, expectedSequence: input.expectedSequence };
  const payload = isRevoke
    ? { ...fields, revokedBy: actorId, reason: ProfileReason.OwnerRequested }
    : { ...fields, disabledBy: actorId, reason: ProfileReason.AdminDisabled };
  const type = isRevoke ? ProfileEventType.Revoked : ProfileEventType.Disabled;
  const event = serverEvent({ ...envelope(binding.silo, subject, type, payload, operationId),
    commandId: input.changeRef,
    principal: { kind: 'human' as const, id: actorId } });
  // Check current permission once after preparation, including when history failed.
  const fresh = await authorityFence(store, performance.now(), [`member-${actorId}`]);
  const options = { requiredRole, fresh };
  await activeMember(store, binding, actorId, options);
  if (loaded.status === 'failed') {
    throw loaded.failure;
  }
  const sequence = await appendControl(store, event, input.expectedSequence, fresh, loaded.original);
  const status = isRevoke ? ProfileControlResult.Revoked : ProfileControlResult.Disabled;
  return { status, sequence, changeRef: input.changeRef };
}

async function prepareControl(store: EventStore, silo: string,
  input: z.infer<typeof controlSchema>, profileSubject: string, subject: string,
  operationId: string) {
  try {
    const profileRows = await history(store, profileSubject, silo, performance.now() + 10_000);
    let rows = profileRows;
    if (subject !== profileSubject) {
      rows = await history(store, subject, silo, performance.now() + 10_000);
    }
    function originalOperation(row: StoredEvent) {
      return row.event.id === operationId;
    }
    const original = rows.find(originalOperation);
    if (!original) {
      requireControlTarget(profileRows, input);
      if ((rows.at(-1)?.sequence ?? 0) !== input.expectedSequence) {
        throw new Error('Connection conflict');
      }
    }
    return { status: 'loaded' as const, original };
  } catch (error) {
    let failure = new Error('Connection history unavailable', { cause: error });
    if (error instanceof Error) {
      failure = error;
    }
    return { status: 'failed' as const, failure };
  }
}

function requireControlTarget(rows: StoredEvent[], input: z.infer<typeof controlSchema>) {
  const state = foldConnection(rows);
  if (state.status !== 'saved_unverified' || state.data?.userId !== input.userId ||
      state.data.serverId !== input.serverId || state.data.profile !== input.profileId) {
    throw new Error('Connection conflict');
  }
}

async function appendControl(store: EventStore, event: EventEnvelope, expectedSequence: number,
  fresh: Awaited<ReturnType<typeof authorityFence>>, original?: StoredEvent) {
  if (original) {
    requireSameEvent(original, event);
    return original.sequence;
  }
  await fresh();
  const command = { event, expectedSequence, historyChecked: true as const,
    deadline: fresh.deadline };
  const result = await store.append(command);
  if (result.status !== 'appended') {
    throw new Error('Connection append unconfirmed');
  }
  const saved = await readEventAt(store, event.subject, result.sequence, performance.now() + 10_000);
  if (!saved) {
    throw new Error('Connection append unconfirmed');
  }
  requireSameEvent(saved, event);
  return saved.sequence;
}

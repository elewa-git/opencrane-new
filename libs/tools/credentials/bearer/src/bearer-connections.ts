/** @file Validate personal connection changes and save references to staged credentials. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { appendConnection, requireSameConnectionEvent as requireSameEvent,
  requireConnectionEnabled } from '@opencrane/tools-credentials-profiles/append';
import type { ConnectionAccessCheck } from '@opencrane/tools-credentials-profiles/types';
import { stageMaterial } from '@opencrane/secrets-connections-staging/material';
import {
  reviewedIdentity, type identityEvidence,
} from '@opencrane/tools-credentials-registration/identity';
import { unavailableIdentity } from '@opencrane/tools-credentials-registration/refusal';
import { foldConnection, sameBindings } from '@opencrane/tools-credentials-history/personal';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { z } from 'zod';
import type { Db } from '@opencrane/projections/db';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { personalCreationSchema as savedSchema } from '@opencrane/events-connections/accounts';
import { MemberRole } from '@opencrane/events-people-membership';
import {
  ProfileControl, ProfileControlResult, ProfileEventType, ProfileReason,
} from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { activeMember, readActiveMember } from '@opencrane/people-access/member-authority';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';

const id = recordIdSchema;
const commandSchema = z.strictObject({ action: z.enum(['create', 'rotate']),
  serverId: id, connectionId: id, profileId: id, changeRef: id,
  expectedSequence: z.int().nonnegative(), expectedGeneration: z.int().nonnegative(),
  appendUntil: z.int().positive() });
const controlSchema = z.strictObject({
  action: z.enum(ProfileControl), userId: id, serverId: id, profileId: id,
  changeRef: id, expectedSequence: z.int().nonnegative(),
});
type Command = z.infer<typeof commandSchema>;
type Verification = ReturnType<typeof identityEvidence> | undefined;
type Custody = Pick<ReturnType<typeof connectionCustody>, 'stage'> & {
  verifyIdentity?: (rows: StoredEvent[], material: string) => Promise<Verification>;
  confirmAccess?: ConnectionAccessCheck;
};
type State = ReturnType<typeof foldConnection>;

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

/** Refuse a change based on an older version of the connection. */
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
  /** Save while this profile is locked. */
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
  /** Find the event saved by an earlier attempt at this change. */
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

/** Load any earlier attempt, or check that the change still fits the saved history. */
async function prepareControl(store: EventStore, silo: string,
  input: z.infer<typeof controlSchema>, profileSubject: string, subject: string,
  operationId: string) {
  try {
    const profileRows = await history(store, profileSubject, silo, performance.now() + 10_000);
    let rows = profileRows;
    if (subject !== profileSubject) {
      rows = await history(store, subject, silo, performance.now() + 10_000);
    }
    /** Find the event saved by an earlier attempt at this change. */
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

/** Require the saved key named by the request. */
function requireControlTarget(rows: StoredEvent[], input: z.infer<typeof controlSchema>) {
  const state = foldConnection(rows);
  if (state.status !== 'saved_unverified' || state.data?.userId !== input.userId ||
      state.data.serverId !== input.serverId || state.data.profile !== input.profileId) {
    throw new Error('Connection conflict');
  }
}

/** Return an earlier result, or save the change while access still holds. */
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

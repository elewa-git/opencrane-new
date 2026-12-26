/** @file Check membership and the registration before saving a personal profile change. */
import { isDeepStrictEqual } from 'node:util';

import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemberRole } from '@opencrane/events-people-membership';
import { activeMember } from '@opencrane/people/member-authority';
import { savedPersonalKeySchema } from '@opencrane/protocol/personal-connections';

import { connectionAccount } from './account.ts';
import type { ConnectionAppend } from './profile.types.ts';

/** Include administrative blocks and profile updates in the conditional append. */
const profileStreams = 'connection-*';

/** Read the saved event under a separate deadline once the conditional write has finished. */
const confirmationTimeoutMs = 10_000;

/** Distinguish an expired or different change from one whose outcome is still uncertain. */
const ProfileFailure = {
  /** The registration or saved command no longer matches this request. */
  Conflict: 'Connection conflict',
  /** No matching receipt is available to confirm the requested change. */
  Unconfirmed: 'Connection append unconfirmed',
  /** An administrator has blocked the member's use of this server. */
  Disabled: 'Connection disabled',
} as const;

/** Confirm only records that identify a specific credential generation. */
const activatedProfile = connectionCreatedDataSchema.required({ activation: true });

/** Report whether account verification succeeded for this saved generation. */
const profileStatus = savedPersonalKeySchema.shape.status.enum;

/** Keep a server block in force even if the member creates another profile. */
function controlSubject(memberId: string, serverId: string)
{
  return `connection-control-${memberId}-${serverId}`;
}

/**
 * Save the credential reference or confirm the original receipt after checking current access.
 * Finish remote calls and credential staging before starting this short permission check.
 */
export async function appendConnection(store: EventStore, binding: Binding, memberId: string,
  append: ConnectionAppend)
{
  const { input, event, server, original } = append;
  const control = controlSubject(memberId, input.serverId);
  const subjects = [`member-${memberId}`, control];
  let fresh: Awaited<ReturnType<typeof authorityFence>>;
  if (append.confirmAccess) {
    fresh = await append.confirmAccess();
  } else {
    fresh = await authorityFence(store, performance.now(), subjects);
  }
  fresh.include(...subjects);
  const connectionSequence = await store.head(profileStreams, fresh.deadline);
  const options = { requiredRole: MemberRole.Member, fresh };
  await activeMember(store, binding, memberId, options);
  await requireConnectionEnabled(store, memberId, input.serverId, fresh.deadline);
  if (original) {
    requireSameConnectionEvent(original, event);
    return connectionReceipt(original);
  }

  const appendUntil = Math.min(input.appendUntil, server.expiresAt);
  /** Refuse a new change when the reviewed registration expired or changed. */
  async function requireCurrentServer()
  {
    if (Date.now() >= appendUntil)
      throw new Error(ProfileFailure.Conflict);
    const sequence = await store.head(`mcp-${input.serverId}`, fresh.deadline);
    if (sequence !== server.sequence)
      throw new Error(ProfileFailure.Conflict);
  }
  /** Recheck the caller's grants and server revision inside the conditional write. */
  async function checkAccess()
  {
    await fresh();
    await requireCurrentServer();
  }

  await requireCurrentServer();
  const currentSequence = await store.head(event.subject, fresh.deadline);
  if (currentSequence !== input.expectedSequence)
    throw new Error(ProfileFailure.Unconfirmed);
  await fresh();
  const deadline = Math.min(fresh.deadline, performance.now() + appendUntil - Date.now());
  const command = {
    event,
    expectedSequence: connectionSequence,
    ...(append.confirmAccess ? { checkAccess } : {}),
    expectedSubject: profileStreams,
    historyChecked: true as const,
    deadline,
  };
  const result = await store.append(command);
  if (result.status !== AppendStatus.Appended)
    throw new Error(ProfileFailure.Unconfirmed);
  const readUntil = performance.now() + confirmationTimeoutMs;
  const saved = await readEventAt(store, event.subject, result.sequence, readUntil);
  if (!saved)
    throw new Error(ProfileFailure.Unconfirmed);
  requireSameConnectionEvent(saved, event);
  return connectionReceipt(saved);
}

/** Refuse a blocked server even when the requested profile has no history. */
export async function requireConnectionEnabled(store: EventStore, memberId: string,
  serverId: string, deadline: number)
{
  const subject = controlSubject(memberId, serverId);
  const sequence = await store.head(subject, deadline);
  if (sequence !== 0)
    throw new Error(ProfileFailure.Disabled);
}

/** Report the original revision and account status without exposing the credential reference. */
function connectionReceipt(row: StoredEvent)
{
  const data = activatedProfile.parse(row.event.data);
  const account = connectionAccount(data.activation);
  const status = account ? profileStatus.verified : profileStatus.saved_unverified;
  return {
    status,
    sequence: row.sequence,
    generation: data.activation.generation,
    changeRef: row.event.commandId,
  };
}

/** Reject a retry that changes the profile, command, member or saved contents. */
export function requireSameConnectionEvent(saved: StoredEvent, attempted: EventEnvelope)
{
  const event = saved.event;
  if (event.id !== attempted.id || event.silo !== attempted.silo ||
      event.subject !== attempted.subject || event.type !== attempted.type ||
      event.commandId !== attempted.commandId || event.principal?.kind !== PrincipalKind.Human ||
      event.principal.id !== attempted.principal?.id ||
      !isDeepStrictEqual(event.data, attempted.data)) {
    throw new Error(ProfileFailure.Conflict);
  }
}

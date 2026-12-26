/** @file Save a tool policy or hosted registration once after checking current administrator access. */
import { authorityFence } from '@opencrane/authz/checks/authority';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { losslessJson } from '@opencrane/events/lossless-json';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { serverEvent } from '@opencrane/event-store/server-event';
import { currentMembership } from '@opencrane/people/ownership/state';

import type { CheckedToolChange } from './hosted-tool-command.types.ts';

/** Keep the same public refusal when a member loses either form of administrator access. */
const accessChanged = 'Access changed';

/** Refuse to save a tool change until the access service has applied every membership event. */
const projectionBehind = 'IAM projection behind';

/** Allow the owner and current administrators to manage tool servers. */
const administratorRoles: readonly string[] = [MemberRole.Owner, MemberRole.Admin];

/**
 * Recheck administrator access and save at most one change before expiry.
 * Confirm an identical retry even when the old conditions would now refuse a new write.
 */
export async function saveToolCommand(
  store: EventStore,
  binding: Binding,
  memberId: string,
  change: CheckedToolChange,
  type: string,
)
{
  const { serverId, payload, command, rows, valid, expiresAt = Infinity } = change;
  const auth = memberAuthorisation(binding);
  const permission = await auth.check(memberId, MemberRole.Admin);
  if (!permission.allowed) {
    throw new Error(accessChanged);
  }
  const fresh = await authorityFence(store, performance.now());
  const membership = await currentMembership(store, binding.silo, memberId, fresh);
  if (!administratorRoles.includes(membership.role)) {
    throw new Error(accessChanged);
  }
  for (const row of membership.facts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error(projectionBehind);
    }
  }
  /** Find a previous attempt with the same command identifier. */
  function matchesCommand(row: StoredEvent)
  {
    return row.event.commandId === command.commandId;
  }
  const prior = rows.find(matchesCommand);
  if (prior) {
    const savedData = JSON.stringify(prior.event.data);
    const payloadData = JSON.stringify(payload);
    const savedDigest = losslessJson(savedData).digest;
    const payloadDigest = losslessJson(payloadData).digest;
    const samePayload = savedDigest === payloadDigest;
    const sameActor = prior.event.principal?.kind === PrincipalKind.Human &&
      prior.event.principal.id === memberId;
    const sameChange = samePayload && sameActor && prior.event.type === type;
    const status = sameChange ? AppendStatus.Appended : AppendStatus.Conflict;
    await fresh();
    return { status, sequence: prior.sequence };
  }
  if (!valid) {
    return { status: AppendStatus.Conflict };
  }
  const fields = envelope(binding.silo, `mcp-${serverId}`, type, payload, command.commandId);
  const principal = { kind: PrincipalKind.Human, id: memberId } as const;
  const event = serverEvent({ ...fields, principal });
  await fresh();
  if (Date.now() >= expiresAt) {
    return { status: AppendStatus.Conflict };
  }
  const deadline = Math.min(fresh.deadline, performance.now() + expiresAt - Date.now());
  // Reuse the history already read and recheck access immediately before publishing.
  const append = { event, expectedSequence: command.expectedSequence, deadline,
    historyChecked: true as const, checkAccess: fresh };
  return store.append(append);
}

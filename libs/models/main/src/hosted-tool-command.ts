/** @file Save a tool policy or hosted registration once after checking current administrator access. */
import { authorityFence, memberAuthorisation, type Binding } from '@opencrane/authz';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { losslessJson } from '@opencrane/events/lossless-json';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { serverEvent } from '@opencrane/event-store/server-event';
import { currentMembership } from '@opencrane/people';

/** Recheck administrator access and save at most one change before expiry. */
export async function saveToolCommand(store: EventStore, binding: Binding, memberId: string,
  serverId: string, type: string, payload: EventPayload,
  command: { commandId: string; expectedSequence: number }, rows: StoredEvent[], valid: boolean,
  expiresAt = Infinity) {
  const auth = memberAuthorisation(binding);
  const permission = await auth.check(memberId, 'admin');
  if (!permission.allowed) {
    throw new Error('Access changed');
  }
  const fresh = await authorityFence(store, performance.now());
  const membership = await currentMembership(store, binding.silo, memberId, fresh);
  if (!['owner', 'admin'].includes(membership.role)) {
    throw new Error('Access changed');
  }
  for (const row of membership.facts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error('IAM projection behind');
    }
  }
  /** Find a previous attempt with the same command identifier. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === command.commandId;
  }
  const prior = rows.find(matchesCommand);
  if (prior) {
    const savedData = JSON.stringify(prior.event.data);
    const payloadData = JSON.stringify(payload);
    const savedDigest = losslessJson(savedData).digest;
    const payloadDigest = losslessJson(payloadData).digest;
    const samePayload = savedDigest === payloadDigest;
    const sameActor = prior.event.principal?.kind === 'human' &&
      prior.event.principal.id === memberId;
    const status = samePayload && sameActor && prior.event.type === type ? 'appended' : 'conflict';
    await fresh();
    return { status, sequence: prior.sequence };
  }
  if (!valid) {
    return { status: 'conflict' };
  }
  const event = serverEvent({ ...envelope(binding.silo, `mcp-${serverId}`, type, payload, command.commandId),
    principal: { kind: 'human' as const, id: memberId } });
  await fresh();
  if (Date.now() >= expiresAt) {
    return { status: 'conflict' };
  }
  const deadline = Math.min(fresh.deadline, performance.now() + expiresAt - Date.now());
  // Reuse the history already read and recheck access immediately before publishing.
  const append = { event, expectedSequence: command.expectedSequence, deadline,
    historyChecked: true as const, checkAccess: fresh };
  return store.append(append);
}

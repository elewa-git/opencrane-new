/** @file Revoke Memory access between preparation and the final dispatch check. */
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { grantStream } from '@opencrane/authz/members';
import { memoryHistory } from '@opencrane/memory/access-history';
import { envelope } from '@opencrane/event-store/model-event';
import type { fixture } from '@opencrane/models/testing';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, vi } from 'vitest';

export const loadedChanges = ['correct', 'forget', 'member_read', 'assistant_read',
  'member_mcp', 'assistant_mcp'] as const;
export type LoadedChange = typeof loadedChanges[number];
/** A normal append returns the saved record. A concurrent seed only confirms completion. */
export type MemoryChangeWriter = (
  subject: string, type: string, data: EventPayload,
) => Promise<EventEnvelope | void>;
type MemoryEventSeed = (events: EventEnvelope[]) => Promise<void>;

export async function writeLoadedMemoryChange(writer: MemoryChangeWriter, scopeId: string,
  change: LoadedChange, memoryId: string) {
  if (change === 'forget' || change === 'correct') {
    const fields = { scopeId, memoryId };
    if (change === 'forget') {
      await writer(`scope-${scopeId}`, 'memory.forgotten', fields);
    } else {
      const corrected = { ...fields, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        keyId: `key:${'a'.repeat(64)}` };
      await writer(`scope-${scopeId}`, 'memory.corrected', corrected);
    }
    return;
  }
  const resourceType = change.endsWith('read') ? 'memory_read' : 'mcp_server';
  const resourceId = resourceType === 'memory_read' ? scopeId : 'memory';
  const granteeKind = change.startsWith('member') ? 'member' : 'assistant';
  const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
  const revoked = { resourceType, resourceId, granteeKind, granteeId, revokedBy: 'alice' };
  // Leave IAM and notifications behind. Saved revocation alone must prevent the send.
  await writer(grantStream(resourceType, resourceId), 'grant.revoked', revoked);
}

export async function seedMemoryChange(seed: MemoryEventSeed, subject: string, type: string,
  data: EventPayload) {
  // Save the event alone while admission waits. Leave unrelated projection work behind.
  const event = { ...envelope('test', subject, type, data), source: 'opencrane-server' };
  await seed([event]);
}

export async function checkDispatchScopeReads(setup: Awaited<ReturnType<typeof fixture>>,
  scopeId: string, revoke: boolean, cold: boolean) {
  const store = setup.nats.store;
  const subject = `scope-${scopeId}`;
  const position = await store.head(subject);
  if (!cold) {
    // Recall gets its facts from PostgreSQL. Prepare the gateway's event history explicitly.
    await memoryHistory(store, subject, 'test', performance.now() + 10_000);
  }
  const admit = setup.actor.admitDispatch.bind(setup.actor);
  async function unrelatedBeforeConfirm(...args: Parameters<typeof admit>) {
    await writeLoadedMemoryChange(setup.append, scopeId, 'forget', 'unloaded');
    return admit(...args);
  }
  const read = store.readStream.bind(store);
  const starts: number[] = [];
  async function* observe(...args: Parameters<typeof read>) {
    if (args[0] === subject) {
      const from = args[1] ?? 1;
      starts.push(from);
      if (from === 1) {
        // Exceed the access deadline while still within the history deadline.
        expect(args[2]! - performance.now()).toBeGreaterThan(2100);
        await delay(2100);
      }
      if (revoke && starts.length === 2 && from === position + 1) {
        // Revoke during final confirmation, after the reservation has been made.
        await writeLoadedMemoryChange(setup.append, scopeId, 'assistant_read', 'private-fact');
      }
    }
    yield* read(...args);
  }
  const admission = vi.spyOn(setup.actor, 'admitDispatch').mockImplementation(unrelatedBeforeConfirm);
  const spy = vi.spyOn(store, 'readStream').mockImplementation(observe);
  try {
    const response = await setup.call();
    expect(response.status, response.text).toBe(revoke ? 403 : 200);
    const expected = cold ? [1, position + 1] : [position + 1, position + 1];
    expect(starts).toEqual(expected);
    if (revoke) {
      expect(setup.received()).toBe(0);
      expect(setup.actor.state.reservations[0]?.settledCents).toBe(0);
    }
  } finally {
    spy.mockRestore();
    admission.mockRestore();
  }
}

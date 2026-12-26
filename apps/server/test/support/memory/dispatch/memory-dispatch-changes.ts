/** @file Revoke Memory access between preparation and the final dispatch check. */

import { setTimeout as delay } from 'node:timers/promises';

import { expect, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { budgetCallDispatchAdmittedDataSchema }
  from '@opencrane/events-budgets-records/reservations';
import { memoryHistory } from '@opencrane/memory/access-history';
import type { fixture } from '@opencrane/models/testing';

import { LoadedChange, type MemoryChangeWriter } from './memory-dispatch-changes.types.ts';

const historyWindowMs = 10_000;
const pastAccessDeadlineMs = 2_100;
const accepted = 200;
const refused = 403;
const readFacts = 'memory_read';
const useServer = 'mcp_server';
const memberGrant = 'member';
const assistantGrant = 'assistant';
const member = 'alice';
const assistant = 'assistant';
const server = 'memory';
const silo = 'test';
const revokedAccess = 'grant.revoked';
const forgotten = 'memory.forgotten';
const correctedFact = 'memory.corrected';
const serverSource = 'opencrane-server';

type MemoryEventSeed = (events: EventEnvelope[]) => Promise<void>;

/** Change the fact or revoke access without updating the projections first. */
export async function writeLoadedMemoryChange(writer: MemoryChangeWriter, scopeId: string,
  change: LoadedChange, memoryId: string)
{
  if (change === LoadedChange.Forget || change === LoadedChange.Correct) {
    const fields = { scopeId, memoryId };
    if (change === LoadedChange.Forget) {
      await writer(`scope-${scopeId}`, forgotten, fields);
    } else {
      const corrected = { ...fields, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        keyId: `key:${'a'.repeat(64)}` };
      await writer(`scope-${scopeId}`, correctedFact, corrected);
    }
    return;
  }
  const resourceType = change.endsWith('read') ? readFacts : useServer;
  const resourceId = resourceType === readFacts ? scopeId : server;
  const granteeKind = change.startsWith(memberGrant) ? memberGrant : assistantGrant;
  const granteeId = granteeKind === memberGrant ? member : assistant;
  const revoked = { resourceType, resourceId, granteeKind, granteeId, revokedBy: member };
  // Leave IAM and notifications behind. Saved revocation alone must prevent the send.
  const stream = grantStream(resourceType, resourceId);
  await writer(stream, revokedAccess, revoked);
}

/** Append a concurrent change while the command waits for permission. */
export async function seedMemoryChange(seed: MemoryEventSeed, subject: string, type: string,
  data: EventPayload)
{
  // Save the event alone while admission waits. Leave unrelated projection work behind.
  const record = envelope(silo, subject, type, data);
  const event = { ...record, source: serverSource };
  await seed([event]);
}

/** Check the read positions and ensure a late revocation prevents delivery and spending. */
export async function checkDispatchScopeReads(setup: Awaited<ReturnType<typeof fixture>>,
  scopeId: string, revoke: boolean, cold: boolean)
{
  const store = setup.nats.store;
  const subject = `scope-${scopeId}`;
  const position = await store.head(subject);
  if (!cold) {
    // Recall gets its facts from PostgreSQL. Prepare the gateway's event history explicitly.
    await memoryHistory(store, subject, silo, performance.now() + historyWindowMs);
  }
  const admit = setup.actor.admitDispatch.bind(setup.actor);
  type Admission = Parameters<typeof admit>;
  /** Insert an unrelated change at admission, then forward the checked dispatch unchanged. */
  async function unrelatedBeforeConfirm<Request>(
    request: Request,
    fresh: Admission[1],
    admittedAt?: Admission[2],
    turn?: Admission[3],
    deadline?: Admission[4],
  )
  {
    await writeLoadedMemoryChange(setup.append, scopeId, LoadedChange.Forget, 'unloaded');
    const dispatch = budgetCallDispatchAdmittedDataSchema.parse(request);
    return admit(dispatch, fresh, admittedAt, turn, deadline);
  }
  const read = store.readStream.bind(store);
  const starts: number[] = [];
  async function* observe(...args: Parameters<typeof read>)
  {
    if (args[0] === subject) {
      const from = args[1] ?? 1;
      starts.push(from);
      if (from === 1) {
        // Exceed the access deadline while still within the history deadline.
        const deadline = args[2];
        if (deadline === undefined)
          throw new Error('Expected a deadline for the full Memory read');
        const remaining = expect(deadline - performance.now());
        remaining.toBeGreaterThan(pastAccessDeadlineMs);
        await delay(pastAccessDeadlineMs);
      }
      if (revoke && starts.length === 2 && from === position + 1) {
        // Revoke during final confirmation, after the reservation has been made.
        await writeLoadedMemoryChange(setup.append, scopeId, LoadedChange.AssistantRead, 'private-fact');
      }
    }
    yield* read(...args);
  }
  const admission = vi.spyOn(setup.actor, 'admitDispatch');
  admission.mockImplementation(unrelatedBeforeConfirm);
  const spy = vi.spyOn(store, 'readStream');
  spy.mockImplementation(observe);
  try {
    const response = await setup.call();
    const status = expect(response.status, response.text);
    const expectedStatus = revoke ? refused : accepted;
    status.toBe(expectedStatus);
    const expected = cold ? [1, position + 1] : [position + 1, position + 1];
    const positions = expect(starts);
    positions.toEqual(expected);
    if (revoke) {
      const delivered = expect(setup.received());
      delivered.toBe(0);
      const settled = expect(setup.actor.state.reservations[0]?.settledCents);
      settled.toBe(0);
    }
  } finally {
    spy.mockRestore();
    admission.mockRestore();
  }
}

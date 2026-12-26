/** @file Send one saved night through the dispatcher to the private Memory preparation route. */
import { once } from 'node:events';
import { createServer } from 'node:http';

import { assert, it, vi } from 'vitest';

import { event } from '@opencrane/event-store/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import { memoryPrepareHandler } from '@opencrane/memory-preparation/handler';
import type { PrepareNight } from '@opencrane/memory-preparation/types';
import { preparationReceiver } from '@opencrane/memory-preparation/receiver';

import { MemoryRecord } from '../records.ts';
import { firstDate, Review } from './inputs.ts';

/** Pin the wire reply for a dispatch that has no confirmed receipt. */
const unconfirmed = 'unknown';
const waitingForChecks = 'qualification_blocked';
const otherSource = 'opencrane-worker';

async function wiredPreparation()
{
  const scopeId = 'd'.repeat(64);
  const nightId = 'a'.repeat(64);
  function checkNight(receivedScope: string, receivedNight: string): ReturnType<PrepareNight>
  {
    assert.equal(receivedScope, scopeId);
    assert.equal(receivedNight, nightId);
    return Promise.resolve({ outcome: Review.Refused });
  }
  const preparation = vi.fn(checkNight);
  const transaction: Query = {
    query()
    {
      throw new Error('Unexpected database query');
    },
  };
  const receive = preparationReceiver(preparation);
  /** Node's listener returns immediately while the request completes asynchronously. */
  function handle(request: Parameters<typeof receive>[0], response: Parameters<typeof receive>[1])
  {
    void receive(request, response);
  }

  const server = createServer(handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Test server unavailable');
    const handler = memoryPrepareHandler(`http://127.0.0.1:${address.port}`);
    const data = {
      scopeId, nightId, batchKey: 'b'.repeat(64), inputRevision: 'c'.repeat(64),
      date: firstDate, bindingRevision: 1, memberId: 'dreamer', acceptedCapCents: 100,
      intendedAt: '2026-10-12T02:00:00.000Z', selectedAt: '2026-10-12T02:00:01.000Z',
      inputRefs: [], action: Review.Due, reason: null,
    };
    const saved: EventEnvelope = { ...event('prepare-http', `scope-${scopeId}`),
      type: MemoryRecord.Reviewed, source: 'opencrane-nightly', data };
    const unrelated = { ...saved, source: otherSource };
    const finished = { ...data, action: Review.NoChanges, reviewedPosition: 1 };
    const completed = { ...saved, data: finished };
    await handler.handle(unrelated, transaction);
    await handler.handle(completed, transaction);
    assert.isEmpty(preparation.mock.calls);
    await handler.handle(saved, transaction);
    assert.deepEqual(preparation.mock.calls, [[scopeId, nightId]]);

    const url = `http://127.0.0.1:${address.port}/maintenance/prepare`;
    const invalid = [
      { scopeId, nightId, memberId: 'dreamer' },
      { scopeId, nightId: '' },
      { scopeId: 'wrong.scope', nightId },
      { scopeId, nightId: 'x'.repeat(201) },
    ];
    for (const request of invalid)
    {
      const refusal = await fetch(url, { method: 'POST', body: JSON.stringify(request) });
      assert.equal(refusal.status, 503);
      assert.equal(await refusal.text(), '{}');
    }
    assert.lengthOf(preparation.mock.calls, 1);
    preparation.mockResolvedValueOnce({ outcome: unconfirmed });
    const body = JSON.stringify({ scopeId, nightId });
    const uncertain = await fetch(url, { method: 'POST', body });
    assert.equal(uncertain.status, 503);
    assert.equal(await uncertain.text(), '{}');
    assert.lengthOf(preparation.mock.calls, 2);

    const waiting = { ...data, action: Review.Refused, reason: waitingForChecks };
    const blocked = { ...saved, data: waiting };
    await handler.handle(blocked, transaction);
    assert.lengthOf(preparation.mock.calls, 3);
  } finally {
    server.close();
    await once(server, 'close');
  }
}

it('sends a due night through the worker and private gateway route', wiredPreparation);

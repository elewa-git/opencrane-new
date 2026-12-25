/** @file Send one saved night through the dispatcher to the private Memory preparation route. */
import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { event } from '@opencrane/event-store/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections';
import { memoryPrepareHandler } from '@opencrane/handlers';
import { maintenanceOrChildRoute } from '@opencrane/models/decision-maintenance';

it('sends a due night through the worker and decision HTTP route', async function wiredPreparation() {
  const scopeId = 'd'.repeat(64);
  const nightId = 'a'.repeat(64);
  const preparation = vi.fn(function prepare(receivedScope: string,
    receivedNight: string) {
    expect(receivedScope).toBe(scopeId);
    expect(receivedNight).toBe(nightId);
    return Promise.resolve({ outcome: 'refused' });
  });
  const transaction: Query = {
    query() { throw new Error('Unexpected database query'); },
  };
  const identity = { jwks: { keys: [] }, issuer: 'test' };
  const listener = { silo: 'acme', identity };
  /** Serve the same installation settings used by the private listener. */
  function receive(request: Parameters<typeof maintenanceOrChildRoute>[0],
    response: Parameters<typeof maintenanceOrChildRoute>[1])
  {
    void maintenanceOrChildRoute(request, response, listener, undefined, preparation);
  }
  const server = createServer(receive);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server unavailable');
    const handler = memoryPrepareHandler(`http://127.0.0.1:${address.port}`);
    const saved = { ...event('prepare-http', `scope-${scopeId}`),
      type: 'memory.maintenance_recorded', source: 'opencrane-nightly',
      data: { scopeId, nightId, batchKey: 'b'.repeat(64), inputRevision: 'c'.repeat(64),
        date: '2026-10-12', bindingRevision: 1, memberId: 'dreamer', acceptedCapCents: 100,
        intendedAt: '2026-10-12T02:00:00.000Z', selectedAt: '2026-10-12T02:00:01.000Z',
        inputRefs: [], action: 'due', reason: null } } as EventEnvelope;
    await handler.handle(saved, transaction);
    expect(preparation).toHaveBeenCalledExactlyOnceWith(scopeId, nightId);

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
      expect(refusal.status).toBe(503);
      expect(await refusal.text()).toBe('{}');
    }
    expect(preparation).toHaveBeenCalledTimes(1);
    preparation.mockResolvedValueOnce({ outcome: 'unknown' });
    const body = JSON.stringify({ scopeId, nightId });
    const uncertain = await fetch(url, { method: 'POST', body });
    expect(uncertain.status).toBe(503);
    expect(await uncertain.text()).toBe('{}');
    expect(preparation).toHaveBeenCalledTimes(2);
  } finally {
    server.close();
    await once(server, 'close');
  }
});

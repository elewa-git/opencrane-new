import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import { TimeoutError } from '@nats-io/transport-node';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { envelope } from '@opencrane/event-store/model-event';
import { installWorker } from '../../../../../infra/dev-stack/test/installation.ts';

async function readsOnlyNewCatalogueChecks(interruptRead: boolean) {
  const nats = await natsFixture();
  const app = Fastify();
  const events = [];
  const checkedAt = new Date().toISOString();
  for (let index = 0; index < 1000; index += 1) {
    const data = { serverId: 'memory', outcome: 'failed', checkedAt,
      reason: 'catalogue_unavailable' };
    const event = envelope('test', 'mcp-memory', 'mcp.catalogue_checked', data);
    events.push(event);
  }
  await nats.seed(events);
  const through = await nats.store.head('mcp-memory');
  const read = nats.store.readStream.bind(nats.store);
  const starts: number[] = [];
  let completed = Promise.withResolvers<void>();
  let delivered = 0;
  let interrupted = false;
  async function* measuredRead(...parameters: Parameters<typeof read>) {
    const [subject, from = 1] = parameters;
    if (subject === 'mcp-*') {
      starts.push(from);
    }
    try {
      for await (const row of read(...parameters)) {
        if (subject === 'mcp-*') {
          if (interruptRead && !interrupted && delivered === 100) {
            interrupted = true;
            throw new TimeoutError();
          }
          delivered += 1;
        }
        yield row;
      }
    } finally {
      if (subject === 'mcp-*') {
        completed.resolve();
      }
    }
  }
  const reader = vi.spyOn(nats.store, 'readStream');
  reader.mockImplementation(measuredRead);
  const timers: Parameters<typeof vi.useFakeTimers>[0] = {
    toFake: ['setInterval', 'clearInterval'],
  };
  vi.useFakeTimers(timers);
  const worker = installWorker(app, nats.store, 'test');
  worker.start();
  await app.ready();
  try {
    for (let index = 0; index < 3; index += 1) {
      completed = Promise.withResolvers<void>();
      await vi.advanceTimersByTimeAsync(1000);
      await completed.promise;
      await vi.advanceTimersByTimeAsync(0);
    }
    const secondStart = interruptRead ? 101 : through + 1;
    expect(starts).toEqual([1, secondStart, through + 1]);
    expect(delivered).toBe(1000);
  } finally {
    await app.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await nats.close();
  }
}

it.each([false, true])('reads each old catalogue check once across polls; interruption: %s',
  readsOnlyNewCatalogueChecks);

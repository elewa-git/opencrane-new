import Fastify from 'fastify';
import { expect, it, onTestFinished, vi } from 'vitest';
import { TimeoutError } from '@nats-io/transport-node';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { installWorker } from '../../../../../infra/dev-stack/test/installation.ts';

type SimulatedFailure = Error | { token: string };

async function logsSafeReconciliationCause(error: SimulatedFailure, causes: string[])
{
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const app = Fastify();
  const warning = vi.spyOn(app.log, 'error');
  const reader = vi.spyOn(nats.store, 'readStream');
  const nextEvent = vi.fn<() => Promise<never>>();
  nextEvent.mockRejectedValue(error);
  async function* failRead(): AsyncGenerator<never, void, void>
  {
    yield nextEvent();
  }
  reader.mockImplementation(failRead);
  const worker = installWorker(app, nats.store, 'test');
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  worker.start();
  await app.ready();
  try {
    await vi.advanceTimersByTimeAsync(1000);
    const details = { event: 'mcp.install_reconciliation_failed', causes };
    expect(warning).toHaveBeenCalledExactlyOnceWith(details, 'MCP install reconciliation unavailable');
  } finally {
    await app.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
}
const cause = new TimeoutError();
const appendFailure = new Error('Discovery append unavailable', { cause });
Object.assign(appendFailure, { token: 'PRIVATE_TOKEN', arguments: { text: 'PRIVATE_FACT' } });
const privateFailure = new Error('PRIVATE_FACT and PRIVATE_TOKEN');
privateFailure.cause = privateFailure;
const failures: [SimulatedFailure, string[]][] = [
  [appendFailure, ['discovery_append_unavailable', 'event_store_unavailable']],
  [privateFailure, ['unclassified']],
  [{ token: 'PRIVATE_TOKEN' }, ['unclassified']],
];
it.each(failures)('logs fixed reconciliation causes without private fields: %#',
  logsSafeReconciliationCause);

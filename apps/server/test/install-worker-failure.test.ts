import Fastify from 'fastify';
import { expect, it, onTestFinished, vi } from 'vitest';
import { TimeoutError, natsFixture } from '@opencrane/event-store/testing';
import { installWorker } from '../src/integrations/install-worker.ts';

async function logsSafeReconciliationCause() {
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const app = Fastify();
  const warning = vi.spyOn(app.log, 'error');
  const reader = vi.spyOn(nats.store, 'readStream');
  const cause = new TimeoutError();
  const error = new Error('Discovery append unavailable', { cause });
  Object.assign(error, { token: 'PRIVATE_TOKEN', arguments: { text: 'PRIVATE_FACT' } });
  async function* failRead(): AsyncGenerator<never> {
    throw error;
  }
  reader.mockImplementation(failRead);
  const worker = installWorker(app, nats.store, 'test');
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  worker.start();
  await app.ready();
  try {
    await vi.advanceTimersByTimeAsync(1000);
    const details = { event: 'mcp.install_reconciliation_failed',
      causes: ['discovery_append_unavailable', 'event_store_unavailable'] };
    expect(warning).toHaveBeenCalledExactlyOnceWith(details,
      'MCP install reconciliation unavailable');
  } finally {
    await app.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
}
it('logs fixed reconciliation causes without private exception fields', logsSafeReconciliationCause);

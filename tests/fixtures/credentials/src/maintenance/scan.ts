/** @file Observe account maintenance across page boundaries, interruptions and restarts. */
import { expect } from 'vitest';

import { scanConnections } from '@opencrane/tools-accounts/scan';

import { events } from '../runtime.ts';
import type { ScanInput, ScanRecord } from './scan.types.ts';

/** Run a real scan and let the test await complete pages before stopping the worker. */
export function runningScan(test: ScanInput, intervalMs?: number) {
  const stop = new AbortController();
  const records: ScanRecord[] = [];
  let pageCompleted = Promise.withResolvers<void>();
  function info(counts: ScanRecord['counts'], message: string) {
    records.push({ counts, message });
    pageCompleted.resolve();
    pageCompleted = Promise.withResolvers<void>();
  }
  const options = { silo: 'test', signal: stop.signal, intervalMs, logger: { info } };
  const done = scanConnections(events.store, test.db, test.store.restart(), options);
  async function close() {
    stop.abort();
    expect(await done).toBeUndefined();
  }
  async function pages(count = 1) {
    // Wait for completed pages rather than a separate polling deadline under load.
    while (records.length < count) {
      await pageCompleted.promise;
    }
  }
  return { stop, done, records, close, pages };
}

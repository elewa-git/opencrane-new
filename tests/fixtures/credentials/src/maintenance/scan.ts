/** @file Observe account maintenance across page boundaries, interruptions and restarts. */
import { expect } from 'vitest';

import { scanConnections } from '@opencrane/tools-accounts/scan';

import { events } from '../runtime.ts';
import type { ScanInput, ScanRecord } from './scan.types.ts';

/** Run a real scan and let the test await complete pages before stopping the worker. */
export function runningScan(test: ScanInput, intervalMs?: number)
{
  const stop = new AbortController();
  const records: ScanRecord[] = [];
  let pageCompleted = Promise.withResolvers<void>();

  /** Release tests waiting for this page before accepting the next page report. */
  function info(counts: ScanRecord['counts'], message: string)
  {
    records.push({ counts, message });
    pageCompleted.resolve();
    pageCompleted = Promise.withResolvers<void>();
  }

  const logger = { info };
  const options = { silo: 'test', signal: stop.signal, intervalMs, logger };
  const done = scanConnections(events.store, test.db, test.store.restart(), options);

  /** Drain an active page and check that the worker returns no private data. */
  async function close()
  {
    stop.abort();
    const result = expect(await done);
    result.toBeUndefined();
  }

  /** Wait for completed page reports without introducing a separate polling deadline. */
  async function pages(count = 1)
  {
    while (records.length < count)
    {
      await pageCompleted.promise;
    }
  }
  return { stop, done, records, close, pages };
}

/** @file Recover retained receipts and pair new relay permits with their close records. */
import { lstat, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { EgressCloseReason, egressObservationId } from '@opencrane/events-egress/observations';
import { createEgressReceipt, recoverEgressReceipt } from './egress-receipt.ts';
import { ReceiptStatus } from './models/egress-receipt.model.ts';
import { EgressRelayRegistry } from './egress-relay.ts';
import type { EgressCloseRecord, RelayHost } from './egress-relay.types.ts';

/** Recover retained observations before opening new relays. */
export async function startEgress(store: EventStore, silo: string, stateDirectory: string,
  refused: () => void, host: RelayHost)
{
  const directory = join(stateDirectory, 'egress');
  let retained: string[];
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const details = await lstat(directory);
    if (!details.isDirectory() || (details.mode & 0o777) !== 0o700) {
      throw new Error('egress_directory_refused');
    }
    retained = await readdir(directory);
  } catch {
    throw new Error('egress_directory_refused');
  }
  const receipts = new Map<string, Awaited<ReturnType<typeof createEgressReceipt>>>();
  for (const name of retained) {
    try {
      const receipt = await recoverEgressReceipt(store, silo, directory, name);
      receipts.set(receipt.observationId, receipt);
      if (await receipt.retry() === ReceiptStatus.Refused)
        refused();
    } catch {
      refused();
    }
  }
  /** Prepare the receipt before the relay can report a closed connection. */
  async function prepare(request: Parameters<EgressRelayRegistry['register']>[0]) {
    const binding = { requestId: request.permitId, permitId: request.permitId,
      channel: 'command' as const, host: request.host, port: request.port };
    const receipt = await createEgressReceipt(store, silo, binding, directory);
    receipts.set(receipt.observationId, receipt);
    /** Discard the empty receipt when no relay could be registered. */
    function cancelPreparation() {
      // Remove only the empty receipt: no relay exists to provide a close record.
      receipts.delete(receipt.observationId);
      refused();
    }
    return cancelPreparation;
  }
  /** Deliver the close record to the receipt for this permit. */
  function capture(record: EgressCloseRecord) {
    const id = egressObservationId(silo, record.permitId);
    if (!receipts.get(id)?.capture(record)) refused();
  }
  const registry = new EgressRelayRegistry(capture, host, prepare);
  let flushing: Promise<void> | undefined;
  /** Keep a receipt available until its outcome is known. */
  async function retry(receipt: Awaited<ReturnType<typeof createEgressReceipt>>)
  {
    const status = await receipt.retry();
    if (status !== ReceiptStatus.Pending) {
      receipts.delete(receipt.observationId);
      if (status === ReceiptStatus.Refused)
        refused();
    }
  }
  /** Wait for one attempt for each receipt in the current batch. */
  async function flushReceipts() {
    const attempts = [...receipts.values()].map(retry);
    await Promise.all(attempts);
  }
  /** Allow the next batch to start after the current one settles. */
  function flushed() {
    flushing = undefined;
  }
  /** Share an unfinished batch with callers waiting to save receipts. */
  function flush() {
    flushing ??= flushReceipts().finally(flushed);
    return flushing;
  }
  /** Avoid starting overlapping batches on the retry timer. */
  function retryPending() {
    // Join an unfinished batch. Each receipt already bounds its store reads and append.
    if (flushing) return;
    void flush().catch(refused);
  }
  const retryTimer = setInterval(retryPending, 1000);
  retryTimer.unref();
  /** Stop new permits and close active relays immediately, leaving receipts to drain on close. */
  function interrupt()
  {
    registry.closeAll(EgressCloseReason.Unavailable);
  }

  /** Stop the relays and wait briefly for final receipts and access checks. */
  async function close()
  {
    clearInterval(retryTimer);
    interrupt();
    let timer: NodeJS.Timeout | undefined;
    /** Limit the shutdown wait to two seconds. */
    function deadline(resolve: () => void) {
      timer = setTimeout(resolve, 2000);
    }
    try {
      // Join receipts added after an earlier retry batch started too.
      const work = Promise.all([flushReceipts(), registry.waitForChecks()]);
      await Promise.race([work, new Promise<void>(deadline)]);
    } finally {
      clearTimeout(timer);
    }
  }
  return { registry, flush, interrupt, close };
}

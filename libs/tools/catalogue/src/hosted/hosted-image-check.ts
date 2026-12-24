/** @file Queue a hosted image check only for the recorded registration or an authorised retry. */
import { isDeepStrictEqual } from 'node:util';
import { PrincipalKind } from '@opencrane/events-envelope';
import { mcpServerRegisteredDataSchema } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { hostedImageCheckRequestedSchema } from '@opencrane/events';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { EventStore } from '@opencrane/event-store';
import { registerHandler, type Handler, type HandlerRuntime, type Scan } from '@opencrane/handlers';
import { readHostedImageScanAttempt } from '../index.ts';
import { readEvents, type EventSource, type Query } from '@opencrane/projections';

/** Supply trusted files and check settings for one verified attempt. */
export type Inputs = {
  /** Load the exact image the registration or retry identifies. */
  prepareImage: Parameters<Scan>[4];
  /** Supply the scanner configuration for this installation. */
  readSettings: Parameters<Scan>[5];
  /** Verify the publisher, licences and vulnerability evidence for the same image. */
  readIndependentChecks: Parameters<Scan>[6];
};
type ReadInputs = (event: EventEnvelope) => Promise<Inputs>;

/** Accept an initial registration or the specific retry a person requested. */
function requestedAttempt(event: EventEnvelope): number | undefined {
  if (event.type === 'mcp.server_registered') {
    const parsed = mcpServerRegisteredDataSchema.safeParse(event.data);
    if (!parsed.success || event.principal?.kind !== PrincipalKind.Human)
      return;
    const data = parsed.data;
    if (data.kind !== ToolServerSource.Hosted || !data.installation ||
        data.registeredBy !== event.principal.id)
      return;
    return data.installation.attemptId;
  }
  if (event.type === 'mcp.image_check_requested') {
    const parsed = hostedImageCheckRequestedSchema.safeParse(event.data);
    if (!parsed.success || event.principal?.kind !== PrincipalKind.Human)
      return;
    return parsed.data.attemptId;
  }
  return;
}

/** Match the full event before using a queue message to request private inputs. */
async function savedTrigger(store: EventStore, silo: string, trigger: EventEnvelope) {
  if (trigger.silo !== silo || !trigger.subject.startsWith('mcp-')) return false;
  const serverId = trigger.subject.slice(4);
  const deadline = performance.now() + 10_000;
  for await (const row of store.readStream(trigger.subject, 1, deadline)) {
    if (row.event.id === trigger.id) {
      return row.event.silo === silo && row.event.subject === `mcp-${serverId}` &&
        isDeepStrictEqual(row.event, trigger);
    }
  }
  return false;
}

/** Give the dispatcher a handler for the current image check. */
export function hostedImageCheckHandler(store: EventStore, silo: string, scan: Scan,
  readInputs: ReadInputs): Handler {
  /** Check the saved request and attempt before asking the scanner to claim the image. */
  async function handle(trigger: EventEnvelope, _transaction: Query,
    attempt?: { signal: AbortSignal }) {
    const number = requestedAttempt(trigger);
    if (!number || !(await savedTrigger(store, silo, trigger))) return;
    const serverId = trigger.subject.slice(4);
    const saved = await readHostedImageScanAttempt(store, silo, serverId);
    if (!saved || saved.attemptId !== number) return;
    // Read trusted settings before claiming the one scan. Missing custody must not consume it.
    const inputs = await readInputs(trigger);
    const result = await scan(store, silo, serverId, number, inputs.prepareImage,
      inputs.readSettings, inputs.readIndependentChecks, attempt?.signal);
    if (result.status !== 'appended') {
      throw new Error('Hosted image check unavailable');
    }
  }
  return registerHandler('check-hosted-image', handle);
}

/** Find the reaction that can restore a missing image check. */
function isImageHandler(handler: Handler) {
  return handler.name === 'check-hosted-image';
}

/** Restore only missing jobs, keeping an existing receipt or queued event. */
async function restorePending(runtime: HandlerRuntime, handler: Handler,
  pending: EventEnvelope[]) {
  let restored = 0;
  for (let start = 0; start < pending.length; start += 256) {
    const batch = pending.slice(start, start + 256);
    /** Check the recorded work and enqueue each missing job in the same transaction. */
    async function restoreBatch(transaction: Query) {
      for (const event of batch) {
        const jobs = await transaction.query<{ data: unknown }>(
          "SELECT data FROM pgboss.job WHERE name='check-hosted-image' AND data->>'id'=$1 LIMIT 1",
          [event.id],
        );
        if (jobs.rows[0] && !isDeepStrictEqual(jobs.rows[0].data, event)) {
          throw new Error('Image recovery job differs from saved event');
        }
        const receipts = await transaction.query(
          "SELECT 1 FROM handler_receipts WHERE handler='check-hosted-image' AND event_id=$1",
          [event.id],
        );
        if (jobs.rows.length || receipts.rows.length) continue;
        await runtime.enqueue(handler, event, transaction);
        restored++;
      }
    }
    await runtime.options.db.transaction(restoreBatch);
  }
  return restored;
}

/** Restore missing jobs from saved attempts without fetching image bytes or scanning. */
export async function recoverHostedImageChecks(runtime: HandlerRuntime, source: EventSource,
  store: EventStore) {
  const handler = runtime.options.handlers.find(isImageHandler);
  if (!handler) return 0;
  const pending = new Map<string, EventEnvelope>();
  const head = await source.head();
  for (let start = 1; start <= head; start += 256) {
    const end = Math.min(start + 255, head);
    for await (const row of readEvents(source, start, end)) {
      const event = row.event;
      if (event.silo !== runtime.options.silo) {
        throw new Error('Image recovery silo mismatch');
      }
      if (requestedAttempt(event)) pending.set(event.subject, event);
    }
  }
  const candidates: EventEnvelope[] = [];
  for (const event of pending.values()) {
    const serverId = event.subject.slice(4);
    const attempt = await readHostedImageScanAttempt(store, runtime.options.silo, serverId);
    if (attempt?.attemptId === requestedAttempt(event)) candidates.push(event);
  }
  let restored = await restorePending(runtime, handler, candidates);
  const failed = await runtime.options.db.query<{ id: string }>(
    "SELECT id FROM pgboss.job WHERE name='check-hosted-image' AND state='failed'",
  );
  for (const job of failed.rows) {
    await runtime.replay(handler.name, job.id, { resetRetries: true });
    restored++;
  }
  return restored;
}

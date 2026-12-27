/** @file Prepare a Gateway update after checking the saved publication against its trigger. */
import { isDeepStrictEqual } from 'node:util';

import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { registerHandler } from '@opencrane/handlers/registration';
import type { HandlerAttempt } from '@opencrane/handlers/queue.types';
import { prepareGatewayConfiguration, PublicationUnavailable }
  from '@opencrane/tools-gateway-publication/generation';
import type { Db, Query } from '@opencrane/projections/db';

/** Prepare gateway settings only for a publication confirmed in the event log. */
export function prepareGatewayConfigurationHandler(store: EventStore, silo: string, db: Db)
{
  /** Keep the job deadline and cancellation signal in force while preparing the settings. */
  async function handle(trigger: EventEnvelope, _transaction: Query, attempt?: HandlerAttempt)
  {
    const parsed = mcpPublicationIntentDataSchema.safeParse(trigger.data);
    if (!parsed.success || trigger.silo !== silo || trigger.type !== ToolReviewEventType.Published ||
        trigger.subject !== `mcp-${parsed.data.serverId}`)
      return;
    const deadline = attempt?.deadline ?? performance.now() + 60_000;
    const timeout = AbortSignal.timeout(Math.max(0, Math.ceil(deadline - performance.now())));
    const signal = attempt ? AbortSignal.any([attempt.signal, timeout]) : timeout;
    try {
      signal.throwIfAborted();
      const rows = await history(store, trigger.subject, silo, deadline);
      signal.throwIfAborted();
      /** Require the complete saved event to match the event that triggered this job. */
      function matches(row: typeof rows[number]) {
        return isDeepStrictEqual(row.event, trigger);
      }
      if (!rows.some(matches)) return;
      if (!db.lock) throw new Error('Gateway locking unavailable');
      const intent = parsed.data;
      /** Keep preparation and delivery in order under the same database lock. */
      async function prepare() {
        const limits = { signal, deadline };
        await prepareGatewayConfiguration(store, silo, intent.serverId, intent.commandId, limits);
      }
      // Share the delivery lock so a saved generation cannot overtake file replacement.
      const lockOptions = { timeoutMs: 1000, signal };
      await db.lock(`gateway-configuration:${silo}`, prepare, lockOptions);
    } catch (error) {
      if (error instanceof PublicationUnavailable) return;
      // Retry store failures without copying event contents into job diagnostics.
      // eslint-disable-next-line preserve-caught-error -- Job errors must not retain private data.
      throw new Error('Gateway preparation unavailable');
    }
  }
  return registerHandler('prepare-gateway-configuration', handle);
}

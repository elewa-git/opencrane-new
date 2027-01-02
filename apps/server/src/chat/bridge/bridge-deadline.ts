/** @file End a takeover request that does not pause the Computer in time. */
import { setTimeout as delay } from 'node:timers/promises';
import { readComputerControl } from '@opencrane/auth-computers/summary';
import type { ComputerControl } from '@opencrane/auth-computers/models/computer-control';
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { pauseTimeRemaining, forgetPauseDeadline } from '@opencrane/computers-control-pausing/observation';
import { saveFailed } from '@opencrane/computers-control-pausing/writer';

/** Follow one pause request until it settles or its time runs out. */
export async function watchTakeoverDeadline(store: EventStore, silo: string,
  assistantId: string, signal: AbortSignal, logger: Logger) {
  let logged = false;
  let observedPosition: number | undefined;
  let control: ComputerControl | undefined;
  while (!signal.aborted) {
    let wait = 250;
    try {
      const position = await store.head(`computer-${assistantId}`);
      if (position !== observedPosition) {
        control = await readComputerControl(store, silo, assistantId);
        observedPosition = position;
      }
      if (signal.aborted) return;
      if (control?.phase !== 'requested' && control?.phase !== 'pausing') {
        forgetPauseDeadline(store, silo, assistantId);
        return;
      }
      const remaining = pauseTimeRemaining(store, silo, control);
      if (remaining === 0) {
        await saveFailed(store, silo, control, position);
        forgetPauseDeadline(store, silo, assistantId);
        return;
      }
      wait = Math.min(wait, remaining);
    } catch {
      // Log once per request without exposing receipts, credentials or upstream errors.
      if (!logged) {
        logged = true;
        logger.warn('Takeover deadline check unavailable; work remains blocked');
      }
    }
    try {
      await delay(wait, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

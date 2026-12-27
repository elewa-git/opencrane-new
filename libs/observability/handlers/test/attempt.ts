/** @file Give the active and inactive tracer tests the same handler operation. */
import type { HandlerRun } from '../src/handler-log.types.ts';

/** Supply an event type independent of the product catalogue and log formatter. */
export const observedEvent = 'effect.observed';

/** Run the first attempt for a saved budget event. */
export const run: HandlerRun = {
  handler: 'settle-budget',
  eventId: 'evt_1',
  eventType: observedEvent,
  stream: 'budget-acme',
  attempt: 1,
};

/** Complete a handler that returns a value to its caller. */
export function succeed(): Promise<string>
{
  return Promise.resolve('ok');
}

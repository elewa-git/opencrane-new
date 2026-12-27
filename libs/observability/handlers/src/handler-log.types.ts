/** @file Identify the saved event and attempt behind one handler trace. */

/** Describe one run of a projection or reaction handler. */
export interface HandlerRun
{
  /** Name the handler, for example "settle-budget". Use its queue name. */
  handler: string;
  /** Identify the event being handled. */
  eventId: string;
  /** Name the event type, for example "effect.observed". */
  eventType: string;
  /** Name the event stream, for example "budget-acme". */
  stream: string;
  /** Count this attempt from 1. Failed jobs retry and may handle the event again. */
  attempt: number;
}

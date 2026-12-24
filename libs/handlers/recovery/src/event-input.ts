/** @file Tell event readers when a storage request can safely be repeated. */
import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { EventReadTimeoutError } from '@opencrane/projections/runner';

/** Recognise interruptions from the event store or from waiting for a finite read. */
export function isEventInputUnavailable(error: Pick<Error, 'name'>): boolean
{
  return error instanceof EventReadTimeoutError || isEventStoreUnavailable(error);
}

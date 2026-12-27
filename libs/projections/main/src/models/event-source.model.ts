/** @file Describe where a projection gets its events and how a failed read can be retried. */
import type { EventStore } from "@opencrane/event-store/jetstream";
import type { StoredEvent } from "@opencrane/event-store/contract";

/** Supply saved events in order. The event store does this in the running services. */
export interface EventSource extends Pick<EventStore, 'head'> {
  /** Send events from this position onwards until the caller stops or the signal aborts. */
  subscribe(
    fromSequence: number,
    signal?: AbortSignal,
  ): AsyncIterable<StoredEvent>;
}

/** Let a caller decide whether to retry a failed read. It must call `read` at least once. */
export type RecoverProjectionRead = (
  operation: 'head' | 'event', read: () => Promise<void>,
) => Promise<void>;

/** Keep an open subscription with the means to stop it. */
export interface EventSubscription {
  /** Cancel the subscription before waiting for it to close. */
  stop: AbortController;
  /** Take the next event from the subscription. */
  iterator: AsyncIterator<StoredEvent, undefined>;
}

/** @file Describe the saved event and live connection needed to deliver a private Stop frame. */
import type { EventStore } from '@opencrane/event-store';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Binding } from '@opencrane/memory-recall/stop';
import type { WebSocket } from 'ws';

/** Several event kinds share the connection. Validate the whole candidate before sending Stop. */
export type StopCandidate<Payload> = Pick<EventEnvelope, 'type'> & {
  /** Validate the event data before matching a withdrawal to this connection. */
  data: Payload;
};

/** Identify the live computer reply that still holds private information. */
export type ActiveTurn = {
  /** Confine the check to one installation. */
  silo: string;
  /** Keep a completed reply eligible for Stop until the computer clears it. */
  pendingClearance?: boolean;
  /** Match the turn, thread and computer generation to the recorded withdrawal. */
  binding: Binding;
  /** Use the existing connection for this computer. */
  socket: {
    /** Check that this connection is still open before sending. */
    readyState: WebSocket['readyState'];
    /** Send the checked Stop frame to this computer only. */
    send(frame: string): void;
  };
};
/** Provide the saved history and the means to check the current connection. */
export type Options = {
  /** Confine the check to one installation. */
  silo: string;
  /** Read the recorded context before trusting a withdrawal request. */
  store: EventStore;
  // Read the current connection after history, without opening or resuming a process.
  /** Look up the original turn without opening a connection. */
  current(binding: Binding): ActiveTurn | undefined;
  /** Refresh the live generation after the history read when the caller can do so. */
  refresh?(): Promise<void>;
};

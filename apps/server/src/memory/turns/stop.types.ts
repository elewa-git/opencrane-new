/** @file Describe the saved event and live connection needed to deliver a private Stop frame. */
import type { WebSocket } from 'ws';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';

/** Match all eight fields of the active reply before sending Stop to the Computer. */
export const identityFields = ['conversationId', 'turnId', 'requesterId', 'assistantId',
  'computerId', 'generation', 'threadId', 'inputGeneration'] as const;

/** Compare only the saved fields that identify a live connection and its input. */
export type Binding = Pick<MemoryContextRecord, typeof identityFields[number]>;

/** Tell the bridge whether this withdrawal reached the original connection. */
export const StopDelivery = {
  /** The frame left Server. Keep the turn until clearance is confirmed. */
  Sent: 'sent',
  /** The withdrawal does not match a reply that still needs clearing. */
  Ignored: 'ignored',
  /** A history or transport failure prevented a reliable decision. */
  Unavailable: 'unavailable',
} as const;

/** Return only the delivery outcome, without exposing private history or transport details. */
export type StopResult = typeof StopDelivery[keyof typeof StopDelivery];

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
  /** Look up the original turn without opening a connection. */
  current(binding: Binding): ActiveTurn | undefined;
  /** Refresh the live generation after the history read when the caller can do so. */
  refresh?(): Promise<void>;
};

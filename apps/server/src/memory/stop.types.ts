import type { EventStore } from '@opencrane/event-store';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Binding } from '@opencrane/memory-recall/stop';
import type { WebSocket } from 'ws';

/** Several event kinds share the connection. Validate the whole candidate before sending Stop. */
export type StopCandidate<Payload> = Pick<EventEnvelope, 'type'> & { data: Payload };

export type ActiveTurn = {
  silo: string;
  pendingClearance?: boolean;
  binding: Binding;
  socket: {
    readyState: WebSocket['readyState'];
    send(frame: string): void;
  };
};
export type Options = {
  silo: string;
  store: EventStore;
  // Read the current connection after history, without opening or resuming a process.
  current(binding: Binding): ActiveTurn | undefined;
  refresh?(): Promise<void>;
};

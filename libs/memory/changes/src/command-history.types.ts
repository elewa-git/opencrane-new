import type { EventStore } from '@opencrane/event-store';

/** A retry can only look up a command within the same silo. */
export type CommandSource = {
  silo: string;
  store: Pick<EventStore, 'readStream'>;
};

/** An assistant cannot claim the receipt of a human with the same identifier. */
export type PrincipalKind = 'human' | 'agent';

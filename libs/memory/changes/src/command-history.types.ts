import type { EventStore } from '@opencrane/event-store/jetstream';

/** A retry can only look up a command within the same silo. */
export type CommandSource = {
  silo: string;
  store: Pick<EventStore, 'readStream'>;
};

/** An assistant cannot claim the receipt of a human with the same identifier. */
export type PrincipalKind = 'human' | 'agent';

/** Match the caller as well as the command id when recovering a lost reply. */
export type CommandLookup = {
  scopeId: string;
  requester: string;
  commandId: string;
  principalKind?: PrincipalKind;
};

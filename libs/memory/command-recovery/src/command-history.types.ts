/** @file Identify a retried Memory command and the silo that owns it. */
import type { EventStore } from '@opencrane/event-store/jetstream';

/** A retry can only look up a command within the same silo. */
export type CommandSource = {
  /** Reject events saved for another installation. */
  silo: string;
  /** Read events without granting permission to append a change. */
  store: Pick<EventStore, 'readStream'>;
};

/** An assistant cannot claim the receipt of a human with the same identifier. */
export type PrincipalKind = 'human' | 'agent';

/** Match the caller as well as the command id when recovering a lost reply. */
export type CommandLookup = {
  /** Identify the scope stream that holds the receipt. */
  scopeId: string;
  /** Match the person whose rights allowed the command. */
  requester: string;
  /** Reuse the identifier supplied on the original attempt. */
  commandId: string;
  /** Use the human receipt unless the caller identifies an agent. */
  principalKind?: PrincipalKind;
};

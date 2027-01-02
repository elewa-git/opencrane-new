/** @file Identify a retry and describe its last known stage in the recovery file. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { PrincipalKind as EventPrincipal } from '@opencrane/events-envelope';

/** A retry can only look up a command within the same silo. */
export type CommandSource = {
  /** Reject events saved for another installation. */
  silo: string;
  /** Read events without granting permission to append a change. */
  store: Pick<EventStore, 'readStream'>;
};

/** An assistant cannot claim the receipt of a human with the same identifier. */
export type PrincipalKind = typeof EventPrincipal.Human | typeof EventPrincipal.Agent;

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

/**
 * Keep the stored spellings when recovering a write after a restart.
 * Record an unconfirmed append before sending it so a lost reply cannot trigger a second write.
 */
export const JournalStage = {
  /** Keep the attempt for cleanup before any append is sent. */
  Prepared: 'prepared',
  /** Wait for proof that the append succeeded or failed before retrying. */
  AwaitingConfirmation: 'unknown',
  /** The append failed and the command can clear its unused key. */
  Failed: 'failed',
} as const;

/** Match the stage recorded in a private recovery file. */
export type JournalStage = typeof JournalStage[keyof typeof JournalStage];

/** @file Describe the two recorded events the active budget writer can reconcile. */
import type { EventStore } from '@opencrane/event-store/jetstream';

/** Keep the dispatcher's event references separate from permission and spending commands. */
export const SettlementPath = {
  /** Read an observed charge or a manual resolution from the permit's stream. */
  Effect: '/settle',
  /** Check that the Computer was lost while a hold was active. */
  Loss: '/computer-lost',
} as const;

/** Give the receiver access to recorded evidence and the refusal audit only. */
export interface SettlementWriter
{
  /** Identify the installation whose log holds the evidence. */
  readonly silo: string;
  /** Record malformed or rejected requests without exposing the event history. */
  readonly store: Pick<EventStore, 'append'>;
  /** Load and reconcile one saved event on the named permit. */
  settleRecorded(permitId: string, eventId: string): Promise<void>;
  /** Check a Computer loss against later claims before changing any holds. */
  computerLostRecorded(subject: string, eventId: string): Promise<void>;
}

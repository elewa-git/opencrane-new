/** @file Describe who may control a Computer and how much of the takeover is confirmed. */
import type { z } from 'zod';
import type {
  TakeoverPreparation, takeoverRequestedDataSchema, takeoverEndReasonSchema,
} from '@opencrane/events-computers-control/control';

import type { ComputerControlPhase, ControlPhase } from './control-phase.model.ts';

type PreparationReason = typeof TakeoverPreparation[keyof typeof TakeoverPreparation];

/** Replay only control transitions consistent with the original request and Computer. */
export type ComputerControl = (Omit<z.infer<typeof takeoverRequestedDataSchema>, 'reason'> & {
  /** Last transition supported by a matching record. */
  phase: Exclude<ControlPhase, typeof ComputerControlPhase.Unverified>;
  /** Explain the request, a failed pause or why the lease ended. */
  reason: PreparationReason | z.infer<typeof takeoverEndReasonSchema>;
  /** Tie the pause receipt to the same supervisor process. */
  supervisorEpoch?: string;
  /** Identify the bridge that accepted the matching stop. */
  bridgeEpoch?: string;
  /** Identify the proof required before a writer session can start. */
  quietReceiptId?: string;
  /** Identify the only writer allowed to control this desktop. */
  writerSessionId?: string;
  /** Tie renewals to the proxy that opened the lease. */
  proxyInstanceId?: string;
  /** Current lease expiry, including accepted renewals. */
  expiresAt?: string;
  /** Latest expiry allowed by the original grant. */
  originalExpiresAt?: string;
  /** Record when the proxy admitted the writer. */
  startedAt?: string;
  /** Record when the proxy confirmed closure. */
  endedAt?: string;
  /** Identify the closure confirmation for this writer. */
  closureReceiptId?: string;
  /** Retain the reason for closing while confirmation is missing. */
  requestedEndReason?: z.infer<typeof takeoverEndReasonSchema>;
  /** Permit more work only after a confirmed return to the assistant. */
  canStartNewWork?: boolean;
  /** Sequence of the most recent transition in the Computer stream. */
  position: number;
  /** Match a retried request with its saved command. */
  commandId: string;
  /** Start the pause deadline at the saved request time. */
  requestedAt: string;
}) | {
  /** Deny access when the saved transition cannot be verified. */
  phase: typeof ComputerControlPhase.Unverified;
  /** Record the position where verification failed. */
  position: number;
};

/** Require saved takeover records that agree with each other. */
export type VerifiedControl = Exclude<ComputerControl, {
  /** Leave out takeovers whose records could not be verified. */
  phase: typeof ComputerControlPhase.Unverified;
}>;

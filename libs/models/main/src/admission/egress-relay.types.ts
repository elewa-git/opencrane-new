import type { egressCloseSchema } from '@opencrane/events';
import type { z } from 'zod';

/** Keep the close record in step with the fields saved in an observation. */
export type EgressCloseRecord = z.output<typeof egressCloseSchema>;

/** Use the same destination after registration and when closing the selected connections. */
export type Destination = Pick<EgressCloseRecord, 'host' | 'port'>;

/** Keep a connection open only while the permit and its checks are current. */
export type Registration = Destination & {
  permitId: string;
  expiresAt: number;
  proofStartedAt?: number;
  recheck?: () => Promise<void>;
  confirm?: () => Promise<void>;
};

/** Use only a recorded close reason so the receipt never includes a private error. */
export type CloseReason = EgressCloseRecord['reason'];

/** Distinguish a confirmed refusal from a check that could not finish. */
export type RecheckReason = Extract<CloseReason, 'revoked' | 'unavailable'>;

/** Give the receipt writer a single account of how the connection ended. */
export type CloseRecord = (record: EgressCloseRecord) => void;

/** Return a way to cancel the prepared receipt if the final access check fails. */
export type Prepare = (request: Registration) => Promise<void | (() => void)>;

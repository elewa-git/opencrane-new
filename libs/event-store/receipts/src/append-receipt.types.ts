/** @file Limit each part of a receipt to the evidence available from that attempt. */
import type { AppendRecovery, AppendRefusal } from './append-receipt.ts';

/** Explain the specific check that prevented a valid write. */
export type AppendRefusalReason = typeof AppendRefusal[keyof typeof AppendRefusal];

/** Distinguish a failed publish from an incomplete check after a refusal. */
export type AppendFailure = typeof AppendRecovery.TransportFailure
  | typeof AppendRecovery.Unconfirmed;

/** Distinguish later events from an unchanged stream after a failed condition. */
export type CheckedRejection = typeof AppendRecovery.Changed | typeof AppendRecovery.Unchanged;

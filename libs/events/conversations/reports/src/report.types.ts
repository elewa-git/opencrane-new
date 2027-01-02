/** @file Give Computer journals the exact labels and reasons accepted during replay. */
import type { BridgeFailure } from './bridge-failure-reason.ts';
import type { commandActivityLabels } from './command-activity-label.ts';

/** A reason safe to store in the journal and send to Server. */
export type BridgeFailureReason = (typeof BridgeFailure)[keyof typeof BridgeFailure];

/** A description safe to store in the journal and show in a conversation. */
export type CommandActivityLabel = (typeof commandActivityLabels)[number];

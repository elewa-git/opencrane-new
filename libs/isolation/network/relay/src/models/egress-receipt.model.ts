/** @file Describe the permit a relay receipt belongs to and how far its save has got. */
import type { EgressChannel } from '@opencrane/events-egress/observations';

/** Tie a receipt to the permit, channel and destination of one relay. */
export type Binding = {
  /** Name the request whose event stream receives the close record. */
  requestId: string;
  /** Name the permit. Each permit has exactly one close record. */
  permitId: string;
  /** Say whether a command or the desktop opened the connection. */
  channel: typeof EgressChannel[keyof typeof EgressChannel];
  /** Give the destination name that was permitted. */
  host: string;
  /** Give the destination port that was permitted. */
  port: number;
};

/** Report a rejected relay receipt without exposing the destination or the saved evidence. */
export const receiptRefusalMessage = 'egress_receipt_refused';

/** Name how far the save of a relay receipt has got. */
export const ReceiptStatus = {
  /** The event log has not confirmed the receipt yet. */
  Pending: 'pending',
  /** The event log holds this exact receipt. */
  Saved: 'saved',
  /** The event log holds a different receipt for the same permit. */
  Refused: 'refused',
} as const;

/** Show whether the receipt is still waiting, saved, or refused because another record exists. */
export type Status = typeof ReceiptStatus[keyof typeof ReceiptStatus];

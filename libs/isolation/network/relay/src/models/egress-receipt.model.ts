/** @file Describe the permit a relay receipt belongs to and how far its save has got. */

/** Tie a receipt to the permit, channel and destination of one relay. */
export type Binding = {
  /** Name the request whose event stream receives the close record. */
  requestId: string;
  /** Name the permit. Each permit has exactly one close record. */
  permitId: string;
  /** Say whether a command or the desktop opened the connection. */
  channel: 'command' | 'desktop';
  /** Give the destination name that was permitted. */
  host: string;
  /** Give the destination port that was permitted. */
  port: number;
};

/** Show whether the receipt is still waiting, saved, or refused because another record exists. */
export type Status = 'pending' | 'saved' | 'refused';

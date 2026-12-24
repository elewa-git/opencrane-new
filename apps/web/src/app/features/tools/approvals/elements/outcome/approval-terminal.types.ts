/** @file Describe dated actions in the review of a finished tool request. */

/** Show one dated step from a saved approval. */
export interface ApprovalTimeRow
{
  /** Name the action recorded at this time. */
  label: string;
  /** Give the time in the same format as the conversation. */
  time: string;
}

/** Identify an approval result with the same symbol in the card and details. */
export const TerminalGlyph = {
  /** Identify a saved approval even when the tool reply is uncertain. */
  Done: 'done',
  /** The deadline elapsed before the tool could act. */
  Clock: 'clock',
  /** The person denied the request. */
  Block: 'block',
  /** The request ended without a decision. */
  Dash: 'dash',
  /** The reviewed tool or connection changed before use. */
  Failed: 'failed',
  /** A grant needed for the operation was revoked. */
  Closed: 'closed',
} as const;

/** Limit the result line to symbols provided by the icon component. */
export type TerminalGlyph = typeof TerminalGlyph[keyof typeof TerminalGlyph];

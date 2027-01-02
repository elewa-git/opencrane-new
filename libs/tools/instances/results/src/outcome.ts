/** @file Recognise the saved outcome of one hosted tool change without opening history. */

/** Report the saved result or ask the caller to keep the original change reference. */
export const McpInstanceOutcome = {
  /** The checked change is already in this run’s history. */
  Applied: 'applied',
  /** The change cannot yet be confirmed for the caller. */
  Unknown: 'unknown',
} as const;

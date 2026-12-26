/** @file Name the stages of a browser read shared across conversation panels. */

/** Keep each list, transcript or search read separate from page access. */
export const ReadState = {
  /** No conversation has been selected or the visit ended. */
  Idle: 'idle',
  /** Wait for the current request to finish. */
  Loading: 'loading',
  /** Show the latest checked result. */
  Ready: 'ready',
  /** Offer a retry without hiding an earlier successful read. */
  Failed: 'failed',
} as const;

/** Restrict each list and transcript read to the states the screen can show. */
export type ReadState = typeof ReadState[keyof typeof ReadState];

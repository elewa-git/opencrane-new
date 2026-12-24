/** @file Describe the outcome of one progress request without retaining a rejected body. */

/** Publish only a reply that passed the screen’s progress validator. */
export type ProgressRead<Progress> =
  | {
    /** The current visit can use the saved answers. */
    kind: 'ready';
    /** Give the store the checked fields it requested. */
    progress: Progress;
  }
  | {
    /** Handle a refusal even if a different step is now open. */
    kind: 'refused';
    /** Distinguish lost access from a transient server failure. */
    status: number;
  }
  | {
    /** Ignore data that arrived after this request was cancelled. */
    kind: 'cancelled';
  };

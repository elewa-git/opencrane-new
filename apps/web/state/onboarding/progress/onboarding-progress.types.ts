/** @file Describe the outcome of one progress request without retaining a rejected body. */

/** Check the read outcome before using saved answers. */
export const ProgressKind = {
  /** Read the validated progress for this visit. */
  Ready: 'ready',
  /** Let the caller handle loss of access or an unavailable read. */
  Refused: 'refused',
  /** Drop a reply for a closed or superseded visit. */
  Cancelled: 'cancelled',
} as const;

/** Publish only a reply that passed the screen’s progress validator. */
export type ProgressRead<Progress> =
  | {
    /** The current visit can use the saved answers. */
    kind: typeof ProgressKind.Ready;
    /** Give the store the checked fields it requested. */
    progress: Progress;
  }
  | {
    /** Handle a refusal even if a different step is now open. */
    kind: typeof ProgressKind.Refused;
    /** Distinguish lost access from a transient server failure. */
    status: number;
  }
  | {
    /** Ignore data that arrived after this request was cancelled. */
    kind: typeof ProgressKind.Cancelled;
  };

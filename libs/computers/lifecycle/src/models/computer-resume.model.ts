/** @file Describe the limits a caller can place on a request to wake a computer. */

/** Stop a wake request that is cancelled or takes too long. */
export type ResumeControl = {
  /** Refuse to continue after this monotonic time in milliseconds. */
  deadline: number;
  /** Cancel the request when the caller no longer needs the computer. */
  signal: AbortSignal;
};

/** Name the computer the caller checked, so a replacement is refused. */
export type ExpectedComputer = {
  /** Match the computer ID in the latest saved claim or resume. */
  computerId: string;
  /** Match the number of the latest claim, which changes when a computer is replaced. */
  generation: number;
};

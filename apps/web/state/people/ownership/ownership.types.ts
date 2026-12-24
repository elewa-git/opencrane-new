/** @file Distinguish ownership replies that permit a fresh review from lost access. */

/** Keep a refused change distinct from a failed status read. */
export const OwnershipResult = {
  /** The list or the saved change passed its checks. */
  Ok: 'ok',
  /** Discard protected details when the session or read access ends. */
  AccessChanged: 'access_changed',
  /** Check whether a particular appointment or the whole page was refused. */
  Refused: 'refused',
  /** Review the proposed change before sending again. */
  Invalid: 'invalid',
  /** Refresh the owner list before another change. */
  Conflict: 'conflict',
  /** Keep at least one owner in the organisation. */
  LastOwner: 'last_owner',
  /** A missing status can still be followed by a late receipt. */
  NotFound: 'not_found',
  /** Do not assume a lost receipt means the request failed. */
  Unavailable: 'unavailable',
} as const;

/** Name the cases where the service supplied no usable result. */
export type OwnershipFailure = Exclude<
  typeof OwnershipResult[keyof typeof OwnershipResult], typeof OwnershipResult.Ok
>;

/** Expose the checked value only after success and keep the reason on refusal. */
export type OwnershipOutcome<T> =
  {
    /** This ownership reply passed the contract checks. */
    kind: typeof OwnershipResult.Ok;
    /** Supply the checked list or change receipt. */
    value: T
  }
  | {
    /** Indicate whether the caller may retry or needs a fresh review. */
    kind: OwnershipFailure;
    /** Retain an explanation when the service supplies one. */
    reason?: string
  };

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

export type OwnershipFailure = Exclude<
  typeof OwnershipResult[keyof typeof OwnershipResult], typeof OwnershipResult.Ok
>;

/** Expose the checked value only after success and keep the reason on refusal. */
export type OwnershipOutcome<T> = { kind: typeof OwnershipResult.Ok; value: T }
  | { kind: OwnershipFailure; reason?: string };

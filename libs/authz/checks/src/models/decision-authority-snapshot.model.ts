/** @file Describe the positions and deadline carried from an earlier access check. */

/** Carry an earlier check forward so that a decision neither gains time nor misses a change. */
export interface DecisionAuthoritySnapshot {
  /** Keep the time at which the earlier check stops being valid. */
  deadline: number;
  /** Give the last event already checked in each stream. Later events are checked again. */
  positions: ReadonlyMap<string, number>;
}

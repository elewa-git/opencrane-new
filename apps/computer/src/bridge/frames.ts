/** @file Name the private preparation messages exchanged with Server on the Computer socket. */

/** Keep routine preparation separate from permission to start a turn. */
export const RoutineFrame = {
  /** Reserve an isolated process for one forthcoming turn. */
  Prepare: 'routine_prepare',
  /** Tell Server which thread the matching turn must use. */
  Prepared: 'routine_prepared',
  /** Leave unrelated conversations running when a reservation fails. */
  Refused: 'routine_prepare_refused',
} as const;

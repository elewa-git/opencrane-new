/** @file Name the stop evidence a Computer supplies before a member can control its desktop. */

/** Record that the executor exited before the bridge checked the desktop. */
export const executorExited = 'exited';

/** State whether the supervisor has proved that the Computer stopped work. */
export const QuietProof = {
  /** The executor exited but proof for the whole desktop is still missing. */
  Unavailable: 'unavailable',
  /** The supervisor confirmed that no work remains active. */
  Complete: 'complete',
} as const;

/** Bind only as many turns as the supervisor can check in one signed stop request. */
export const maxBridgeTurns = 64;

/** Identify the supervisor's receipt when the executor has stopped accepting work. */
export const executorStop = 'executor_stop';

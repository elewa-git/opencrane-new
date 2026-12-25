/** @file Keep the Codex wire examples used by the bridge tests independent of production values. */

/** Identify the Codex requests and notifications expected in an assistant session. */
export const SessionExample = {
  /** Open a fresh thread for this requester's work. */
  StartThread: 'thread/start',
  /** Request the existing thread when continuing a permitted conversation. */
  ResumeThread: 'thread/resume',
  /** Execute the next assistant turn. */
  StartTurn: 'turn/start',
  /** Report termination of a model turn. */
  FinishTurn: 'turn/completed',
  /** Mark a turn as successful in that notification. */
  Completed: 'completed',
} as const;

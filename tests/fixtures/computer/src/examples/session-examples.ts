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
  /** Interrupt the selected turn while leaving the connection open. */
  InterruptTurn: 'turn/interrupt',
  /** Stop delivering updates for one thread. */
  ReleaseThread: 'thread/unsubscribe',
  /** List the threads still holding resources. */
  LoadedThreads: 'thread/loaded/list',
  /** Report that the native process has closed its thread. */
  ThreadClosed: 'thread/closed',
  /** Append text to a reply as the model produces it. */
  MessageDelta: 'item/agentMessage/delta',
  /** Confirm that Codex honoured the request to stop. */
  Interrupted: 'interrupted',
  /** Report that the model turn could not finish. */
  Failed: 'failed',
  /** End the current command item in the native thread. */
  ItemFinished: 'item/completed',
  /** Identify a local command in the native stream. */
  CommandItem: 'commandExecution',
  /** Confirm that no further events should be delivered. */
  Unsubscribed: 'unsubscribed',
} as const;

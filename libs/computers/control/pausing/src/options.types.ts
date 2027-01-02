/** @file Describe the stop request and the unverified reply exchanged with the supervisor. */

/** Bind the stop request to the exact computer, operation and set of running turns. */
export type StopInput = {
  /** Identify the Computer running the affected turns. */
  computerId: string;
  /** Refuse a reply for an earlier installation of that Computer. */
  generation: number;
  /** Select the Kubernetes Pod that received the request. */
  podUid: string;
  /** Tie the stop to the member’s request for control. */
  takeoverId: string;
  /** Name the exact set of running turns that must stop. */
  affectedTurnIds: string[];
};

/** Preserve the parsed reply. Only the strict receipt check can give its fields a type. */
export type StopReply = string | number | boolean | null | object;

/** The bridge checks the connection and time limit again before using this reply. */
export type StopExecution = (input: StopInput) => Promise<StopReply>;

/** @file Describe the checks required before a fact can change. */
import type { StoredEvent } from '@opencrane/event-store/contract';

/** A full recheck returns no value. A single check reports whether any stream advanced. */
export type WriteAuthority = (() => Promise<void | boolean>) & {
  /** Finish the check by this time on the caller’s monotonic clock. */
  deadline: number;
};

/** Bind the prepared history and final access checks to the agent's original turn. */
export type AgentChange = {
  /** Check revisions against the scope history prepared for this change. */
  rows: StoredEvent[];
  /** Recheck the original permission before the deadline. */
  checkAccess: WriteAuthority;
  /** Verify the turn and its supporting facts again before saving. */
  confirm: () => Promise<void>;
  /** Bind the change to its source conversation. */
  conversation: string;
  /** Identify the turn that loaded the facts. */
  turn: string;
  /** Match this change to the original tool call. */
  requestId: string;
};

/** @file Describe the signals and calls exchanged with one isolated child process. */

import type { RecallOwner } from '../../private/recall/receipts.types.ts';

/** Connection to an isolated child and the signals used to retire it. */
export interface PrivateSession {
  /** Identity required when this session permits Recall. */
  recallOwner?: RecallOwner | undefined;
  /** Send a request to the private child. */
  rpc(this: void, method: string, params: Record<string, unknown>): Promise<unknown>;
  /** Ask the session to release its connection. */
  close(this: void): void;
  /** Signal that the private connection has closed. */
  closed: Promise<void>;
  /** Optional proof that the child process has exited. */
  exited?: Promise<void>;
}

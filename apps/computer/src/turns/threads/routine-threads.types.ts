/** @file Describe the signals and calls exchanged with one isolated child process. */

import type { CodexRpc } from '../../codex/notifications/requests.types.ts';
import type { RecallOwner } from './thread-loads.types.ts';

/** Connection to an isolated child and the signals used to retire it. */
export interface PrivateSession {
  /** Identity required when this session permits Recall. */
  recallOwner?: RecallOwner | undefined;
  /** Send a request to the private child. */
  rpc: CodexRpc;
  /** Ask the session to release its connection. */
  close(this: void): void;
  /** Signal that the private connection has closed. */
  closed: Promise<void>;
  /** Optional proof that the child process has exited. */
  exited?: Promise<void>;
}

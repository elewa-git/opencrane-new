/** @file Describe the browser cursor and process identity used to check replica failover. */

import type { RealtimeMessage } from '@opencrane/protocol-people-updates/types';

/** Keep only the fields required to compare a socket reply with the saved event. */
export interface Delivery {
  /** Distinguish member records, connection readiness, refusals and cursor resets. */
  type: RealtimeMessage['type'];
  /** Identify the saved change reached by the reader. */
  position: number;
  /** Invalidate old cursors after a directory rebuild. */
  generation: number;
  /** Identify the affected member only for a directory record. */
  memberId?: string;
}

/** Prove that a reconnect used two independent listeners. */
export interface Replica {
  /** Identify the running Server process. */
  pid: number;
  /** Identify its private HTTP listener. */
  port: number;
}

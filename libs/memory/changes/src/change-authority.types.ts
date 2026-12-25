import type { StoredEvent } from '@opencrane/event-store/contract';

/** A full recheck returns no value. A single check reports whether any stream advanced. */
export type WriteAuthority = (() => Promise<void | boolean>) & { deadline: number };

/** Bind the prepared history and final access checks to the agent's original turn. */
export type AgentChange = {
  rows: StoredEvent[];
  checkAccess: WriteAuthority;
  confirm: () => Promise<void>;
  conversation: string;
  turn: string;
  requestId: string;
};

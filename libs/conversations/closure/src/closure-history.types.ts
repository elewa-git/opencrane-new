/** @file Describe the turn history used to finish outstanding work after a conversation closes. */
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Keep each turn tied to the computer that started it. */
export type Assistant = {
  /** Give the assistant's latest computer status event. */
  current: StoredEvent['event'] | undefined;
  /** List the turns a computer has started. */
  started: Set<string>;
  /** List the started turns that ran in the restricted mode and need a confirmed exit. */
  privateStarted: Set<string>;
  /** List the turns with a recorded ending on the computer's stream. */
  closed: Set<string>;
  /** List the turns cut off when their computer was lost or replaced. */
  lostTurns: Set<string>;
  /** Find which computer started each turn. */
  turnComputers: Map<string, string>;
  /** Find how each ended turn finished. */
  closedStatuses: Map<string, 'completed' | 'failed'>;
};

/** Keep closure cancellations distinct from a turn that ended on its own. */
export type SavedTurns = {
  /** List turns whose ending is already in the conversation. */
  ended: Set<string>;
  /** List turns that cleanup ended without waiting for a computer. */
  cancelled: Set<string>;
  /** List turns whose start a computer reported to the conversation. */
  starts: Set<string>;
  /** List private turns whose own computer confirmed that the process exited. */
  exited: Set<string>;
};

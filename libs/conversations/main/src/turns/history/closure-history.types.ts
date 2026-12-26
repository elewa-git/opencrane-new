import type { StoredEvent } from '@opencrane/event-store/contract';

/** Keep each turn tied to the computer that started it. */
export type Assistant = {
  current: StoredEvent['event'] | undefined;
  started: Set<string>;
  privateStarted: Set<string>;
  closed: Set<string>;
  lostTurns: Set<string>;
  turnComputers: Map<string, string>;
  closedStatuses: Map<string, 'completed' | 'failed'>;
};

/** Keep closure cancellations distinct from a turn that ended on its own. */
export type SavedTurns = { ended: Set<string>; cancelled: Set<string>; starts: Set<string>;
  exited: Set<string> };

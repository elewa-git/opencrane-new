/** @file Describe the latest join or removal kept for each participant of a conversation. */
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Keep the first join of each period and remember removals that replace an older period. */
export type Change = {
  /** Hold the join that counts, or the removal when nobody has rejoined since. */
  row: StoredEvent;
  /** Show that an earlier join must be dropped before this change applies. */
  hasRemoval: boolean;
  /** Give the position of the latest change, even when an earlier join still counts. */
  position: number;
};

/** Find the change that matters for each participant ID. */
export type Changes = Map<string, Change>;

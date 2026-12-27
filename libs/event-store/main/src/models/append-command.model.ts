/** @file Describe a request to save one event and the conditions it depends on. */

/** Supply a proposed event and the conditions that must still hold at publication. */
export interface AppendCommand {
  /** Offer the event unchecked. The store refuses it if its type or fields are wrong. */
  event: unknown;
  /** Give the last position the caller read. The write conflicts if a later event exists. */
  expectedSequence: number;
  /** Stop retries when the caller's access check expires. Use store.clock.now(). */
  deadline?: number;
  /** Recheck the caller's original access snapshot inside the conditional append. */
  checkAccess?: () => Promise<unknown>;
  /** Stop further publishes when the caller withdraws permission. */
  signal?: AbortSignal;
  /** Check this subject through expectedSequence and find no earlier matching command. */
  historyChecked?: true;
  /** Check the whole category, such as member-*, instead of one entity. */
  expectedSubject?: string;
  /** Check the whole log position for selected changes that read several streams. */
  expectedGlobalSequence?: number;
}

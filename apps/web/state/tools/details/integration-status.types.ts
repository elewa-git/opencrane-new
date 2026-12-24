/** @file Distinguish progress on a review from the result of publishing it. */

/** Track review and publication separately so a lost reply never confirms a change. */
export type PublicationChangeState = 'loading' | 'disabled' | 'reviewing' | 'publishing' | 'applying'
  | 'unknown-review' | 'unknown-publication' | 'conflict' | 'failed' | 'confirmed';

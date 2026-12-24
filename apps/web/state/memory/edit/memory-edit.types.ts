/** @file Define how an editor follows one correction from review to a checked detail. */
import type { Signal } from '@angular/core';
import type { MemoryCorrectionResult } from '@opencrane/protocol-memory-receipts/types';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import type { MemoryFact } from '@opencrane/protocol-memory-reads/types';
import type { DetailRead } from '../requests/memory-panel-reads.types';

/** Choose the controls available at each step of a correction. */
export const EditState = {
  /** No draft is open. */
  Closed: 'closed',
  /** The person can change the reviewed text. */
  Editing: 'editing',
  /** Wait for a correction or status reply before accepting more input. */
  Sending: 'sending',
  /** Check the existing command instead of sending another correction. */
  Unconfirmed: 'unconfirmed',
  /** Keep the draft until the person reviews the latest revision. */
  Conflict: MemoryChangeOutcome.Conflict,
  /** Wait for the latest version after a conflict. */
  Reading: 'reading',
  /** The change is confirmed. Its new detail may still be loading. */
  Accepted: MemoryChangeOutcome.Accepted,
  /** The selected fact can no longer be edited. */
  Missing: 'missing',
} as const;

/** Limit editor state to the steps a correction can reach. */
export type EditState = typeof EditState[keyof typeof EditState];
/** Only a confirmed correction carries the revision the panel should wait for. */
export type CorrectionReceipt = Extract<MemoryCorrectionResult, {
  /** Exclude conflicts and replies without a confirmed change. */
  outcome: typeof MemoryChangeOutcome.Accepted
}>;

/** Keep the review within the lifetime of the selected fact. */
export interface EditorContext
{
  /** Read the current fact when the editor opens. */
  fact: Signal<MemoryFact>;
  /** Keep the correction within the selected collection. */
  scopeId: Signal<string>;
  /** Offer editing only while the panel permits correction. */
  enabled: Signal<boolean>;
  /** Apply a checked detail or report that the fact has disappeared. */
  refreshed(result: DetailRead): void;
  /** Clear the panel if this person can no longer access the fact. */
  accessLost(): void;
}

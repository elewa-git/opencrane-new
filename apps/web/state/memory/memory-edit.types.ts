import type { Signal } from '@angular/core';
import type { MemoryCorrectionResult } from '@opencrane/protocol';
import type { MemoryFact } from '@opencrane/protocol-memory-reads/types';
import type { DetailRead } from './memory-panel-reads.types';

export const EditState = {
  Closed: 'closed',
  Editing: 'editing',
  Sending: 'sending',
  Unconfirmed: 'unconfirmed',
  Conflict: 'conflict',
  Reading: 'reading',
  Accepted: 'accepted',
  Missing: 'missing',
} as const;

export type EditState = typeof EditState[keyof typeof EditState];
export type CorrectionReceipt = Extract<MemoryCorrectionResult, { outcome: 'accepted' }>;

/** Keep the review within the lifetime of the selected fact. */
export interface EditorContext
{
  fact: Signal<MemoryFact>;
  scopeId: Signal<string>;
  enabled: Signal<boolean>;
  refreshed(result: DetailRead): void;
  accessLost(): void;
}

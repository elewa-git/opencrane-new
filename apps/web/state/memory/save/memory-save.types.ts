/** @file Keep a new Memory fact tied to its original collection and save request. */
import type { MemorySaveCommand } from '@opencrane/protocol-memory-save/types';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import type { MemoryScope, MemorySource } from '@opencrane/protocol-memory-reads/types';

/** An unconfirmed save can be checked but cannot be sent again. */
export const SaveState = {
  /** The draft can still change. */
  Editing: 'editing',
  /** Wait for a reply before sending another request. */
  Saving: 'saving',
  /** The service confirmed a save in the requested collection. */
  Saved: MemoryChangeOutcome.Saved,
  /** The draft was rejected and may be corrected. */
  Failed: MemoryChangeOutcome.Failed,
  /** Wait before retrying the existing command. */
  Busy: 'busy',
  /** Recover the result by id without resending the draft. */
  Unconfirmed: 'unconfirmed',
} as const;

/** Limit the form to the supported save states. */
export type SaveState = typeof SaveState[keyof typeof SaveState];

/** Capture the audience and possible sources when the form opens. */
export interface SaveContext
{
  /** Save to this collection even if subsequent replies arrive late. */
  scopeId: string;
  /** Offer preferences only when the collection belongs to the person. */
  scopeKind: MemoryScope['scopeKind'] | undefined;
  /** Choose source references only from the detail the person can read. */
  sources: MemorySource[];
}

/** Keep the destination and original command together during retries and status checks. */
export interface PendingSave
{
  /** Use this collection for every request about the pending command. */
  scopeId: string;
  /** Preserve the exact draft and command id across a busy retry. */
  payload: MemorySaveCommand;
}

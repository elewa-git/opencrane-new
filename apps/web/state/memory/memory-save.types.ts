import type { MemorySaveCommand } from '@opencrane/protocol';
import type { MemoryScope, MemorySource } from '@opencrane/protocol-memory-reads/types';

/** An unconfirmed save can be checked but cannot be sent again. */
export const SaveState = {
  Editing: 'editing',
  Saving: 'saving',
  Saved: 'saved',
  Failed: 'failed',
  Busy: 'busy',
  Unconfirmed: 'unconfirmed',
} as const;

export type SaveState = typeof SaveState[keyof typeof SaveState];

export interface SaveContext
{
  scopeId: string;
  scopeKind: MemoryScope['scopeKind'] | undefined;
  sources: MemorySource[];
}

export interface PendingSave
{
  scopeId: string;
  payload: MemorySaveCommand;
}

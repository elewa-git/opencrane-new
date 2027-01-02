/** @file Verify that a proposed fact cites the requester or a chat message they can still open. */
import type { z } from 'zod';

import type { memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { messageAccess } from '@opencrane/memory-history/message-source';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

/** Use the same source fields that are recorded when saving a fact. */
type Source = z.infer<typeof memoryWrittenDataSchema>['sources'][number];

/** Require a statement by this requester or a message they can still open. */
export async function checkSources(options: MemoryOptions, requester: string, scope: Scope,
  sources: Source[], commandId: string): Promise<void>
{
  for (const source of sources) {
    if ('memberId' in source) {
      if (source.memberId !== requester || source.commandId !== commandId) {
        throw new MemoryRefused();
      }
    } else {
      // A private message cannot serve as evidence for everyone in a shared scope.
      if (scope.scopeKind !== MemoryScopeKind.Person) {
        throw new MemoryRefused();
      }
      try {
        await messageAccess(options, requester, source);
      } catch (error) {
        if (error instanceof Error && isChatRefused(error)) {
          throw new MemoryRefused();
        }
        throw error;
      }
    }
  }
}

/** @file Verify that a proposed fact cites the requester or a chat message they can still open. */
import { memoryWrittenDataSchema } from '@opencrane/events/memory';
import { isChatRefused } from '@opencrane/conversations/access';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { z } from 'zod';
import { messageAccess } from '@opencrane/memory-history/message-source';

type Source = z.infer<typeof memoryWrittenDataSchema>['sources'][number];
/** Require a statement by this requester or a message they can still open. */
export async function checkSources(options: MemoryOptions, requester: string, scope: Scope,
  sources: Source[], commandId: string) {
  for (const source of sources) {
    if ('memberId' in source) {
      if (source.memberId !== requester || source.commandId !== commandId) {
        throw new MemoryRefused();
      }
    } else {
      // Refuse chat sources in shared notes too. Current chats have no durable whole-group audience.
      if (scope.scopeKind !== 'person') {
        throw new MemoryRefused();
      }
      try {
        await messageAccess(options, requester, source);
      } catch (error) {
        if (isChatRefused(error)) {
          throw new MemoryRefused();
        }
        throw error;
      }
    }
  }
}

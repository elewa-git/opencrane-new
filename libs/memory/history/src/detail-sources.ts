import { memoryWrittenDataSchema } from '@opencrane/events/memory';
import { isChatRefused } from '@opencrane/conversations/access';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { messageAccess } from './message-source.ts';
import { z } from 'zod';

export type FactSource = z.infer<typeof memoryWrittenDataSchema>['sources'][number];
type SourceStatus =
  | { status: 'available'; label: "a member's statement" }
  | { status: 'available'; reference: Extract<FactSource, { conversationId: string }> }
  | { status: 'refused' | 'unavailable' };

/** Hide each source the requester cannot open without losing the rest of the fact. */
export async function sourceStatuses(options: MemoryOptions, requester: string, raw: FactSource[]) {
  const sources = memoryWrittenDataSchema.shape.sources.parse(raw);
  const results: SourceStatus[] = [];
  for (const source of sources) {
    if ('memberId' in source) {
      // Describe the kind of source without revealing who wrote it or their private command.
      const statement: SourceStatus = { status: 'available', label: "a member's statement" };
      results.push(statement);
      continue;
    }
    try {
      await messageAccess(options, requester, source);
      const available: SourceStatus = { status: 'available', reference: source };
      results.push(available);
    } catch (error) {
      let status: 'refused' | 'unavailable' = 'unavailable';
      if (isChatRefused(error) || error instanceof MemoryRefused) {
        status = 'refused';
      }
      const hidden: SourceStatus = { status };
      results.push(hidden);
    }
  }
  return results;
}

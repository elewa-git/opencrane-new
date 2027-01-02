/** @file Show a source only if the current member can still open the original message. */

import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { MemoryReadStatus } from '@opencrane/protocol-memory-reads/values';

import type { FactSource, MessageSource } from './facts.types.ts';
import { messageAccess } from './message-source.ts';

const memberStatement = "a member's statement";

type Available = typeof MemoryReadStatus.Available;
type Hidden = typeof MemoryReadStatus.Refused | typeof MemoryReadStatus.Unavailable;
type SourceStatus =
  | { status: Available; label: typeof memberStatement }
  | { status: Available; reference: MessageSource }
  | { status: Hidden };

/** Hide each source the requester cannot open without losing the rest of the fact. */
export async function sourceStatuses(options: MemoryOptions, requester: string, raw: FactSource[])
{
  const sources = memoryWrittenDataSchema.shape.sources.parse(raw);
  const results: SourceStatus[] = [];
  for (const source of sources) {
    if ('memberId' in source) {
      // Describe the kind of source without revealing who wrote it or their private command.
      const statement: SourceStatus = { status: MemoryReadStatus.Available, label: memberStatement };
      results.push(statement);
      continue;
    }
    try {
      await messageAccess(options, requester, source);
      const available: SourceStatus = { status: MemoryReadStatus.Available, reference: source };
      results.push(available);
    } catch (error) {
      let status: Hidden = MemoryReadStatus.Unavailable;
      if (error instanceof Error && (isChatRefused(error) || error instanceof MemoryRefused)) {
        status = MemoryReadStatus.Refused;
      }
      const hidden: SourceStatus = { status };
      results.push(hidden);
    }
  }
  return results;
}

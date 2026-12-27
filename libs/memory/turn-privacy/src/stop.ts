/** @file Match a withdrawal to the recorded private turn before Server sends Stop. */

import { isDeepStrictEqual } from 'node:util';

import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { readRecordedContext } from '@opencrane/events-memory-context';

/** Require the saved withdrawal for the exact private turn before allowing Stop. */
export function confirmedBinding(chat: ChatFacts,
  candidate: ReturnType<typeof readRecordedContext>)
{
  const context = chat.memoryContext;
  const encoded = context?.events.get(candidate.id);
  if (encoded === undefined)
    return undefined;
  const stored = readRecordedContext(encoded);
  if (!isDeepStrictEqual(stored, candidate))
    return undefined;
  const saved = stored.data;
  if (chat.created?.['mode'] !== ConversationMode.Assistant ||
      chat.created['contextKind'] === sharedChildContext ||
      chat.created['createdBy'] !== saved.requesterId ||
      chat.created['assistantId'] !== saved.assistantId) {
    return undefined;
  }
  return saved;
}

import { readRecordedContext } from '@opencrane/events-memory-context';
import type { ChatFacts } from '@opencrane/conversations/chat-summary/types';

/** Require the saved withdrawal for the exact private turn before allowing Stop. */
function confirmedBinding(chat: ChatFacts,
  candidate: ReturnType<typeof readRecordedContext>) {
  const context = chat.memoryContext;
  const encoded = context?.events.get(candidate.id);
  if (encoded !== JSON.stringify(candidate)) {
    return undefined;
  }
  const saved = readRecordedContext(encoded).data;
  if (chat.created?.['mode'] !== 'agent_session' ||
      chat.created['contextKind'] === 'shared_child' ||
      chat.created['createdBy'] !== saved.requesterId ||
      chat.created['assistantId'] !== saved.assistantId) {
    return undefined;
  }
  return saved;
}

export { confirmedBinding };

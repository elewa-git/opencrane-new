import { memoryContextRecordedEventSchema, type MemoryContextRecord } from '@opencrane/events';
import type { ChatFacts } from '@opencrane/conversations/chat-summary';

const identityFields = ['conversationId', 'turnId', 'requesterId', 'assistantId',
  'computerId', 'generation', 'threadId', 'inputGeneration'] as const;
type Binding = Pick<MemoryContextRecord, typeof identityFields[number]>;

/** Require the saved withdrawal for the exact private turn before allowing Stop. */
function confirmedBinding(chat: ChatFacts,
  candidate: ReturnType<typeof memoryContextRecordedEventSchema.parse>) {
  const context = chat.memoryContext;
  const encoded = context?.events.get(candidate.id);
  if (encoded !== JSON.stringify(candidate)) {
    return undefined;
  }
  const decoded: unknown = JSON.parse(encoded);
  const saved = memoryContextRecordedEventSchema.parse(decoded).data;
  if (chat.created?.['mode'] !== 'agent_session' ||
      chat.created['contextKind'] === 'shared_child' ||
      chat.created['createdBy'] !== saved.requesterId ||
      chat.created['assistantId'] !== saved.assistantId) {
    return undefined;
  }
  return saved;
}

export { confirmedBinding, identityFields, type Binding };

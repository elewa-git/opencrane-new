import { conversationCreatedDataSchema, sessionAssistantSchema, sessionConfiguration }
  from '@opencrane/events';
import type { EventStore } from '@opencrane/event-store';
import type { ChatFacts } from '@opencrane/conversations/chat-summary';
import { creationEvent } from '@opencrane/conversations/private-session';

export async function mustRefuseMemoryReport(store: Pick<EventStore, 'readStream'>,
  silo: string, facts: ChatFacts) {
  if (facts.memoryContext === undefined) {
    return false;
  }
  const conversation = conversationCreatedDataSchema.parse(facts.created);
  if (conversation.mode !== 'agent_session') {
    return true;
  }
  const event = await creationEvent(store, silo,
    `assistant-${conversation.assistantId}`, 'assistant.created');
  const assistant = sessionAssistantSchema.parse(event.data);
  const input = { conversation, assistantKind: assistant.kind,
    requestedMode: facts.message?.executionMode, memoryEnabled: true };
  const configuration = sessionConfiguration(input);
  // Keep shared and routine output private even when its report claims personal settings.
  return configuration.memory !== 'personal';
}

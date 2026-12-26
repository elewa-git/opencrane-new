import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events/session-configuration';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { ChatFacts } from '@opencrane/conversations/chat-summary/types';
import { creationEvent } from '@opencrane/conversations/private-session';

/** Check the saved session before any report can expose private Memory in chat history. */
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

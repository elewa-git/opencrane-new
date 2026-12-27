/** @file Prevent shared and routine sessions from reporting private Memory as public output. */

import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { sessionConfiguration } from '@opencrane/events/session-configuration';
import { SessionMemory } from '@opencrane/events/session-configuration/types';
import { AssistantEventType, sessionAssistantSchema } from '@opencrane/events-agents';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';

/** Check the saved session before any report can expose private Memory in chat history. */
export async function mustRefuseMemoryReport(store: Pick<EventStore, 'readStream'>,
  silo: string, facts: ChatFacts)
{
  if (facts.memoryContext === undefined) {
    return false;
  }
  const conversation = conversationCreatedDataSchema.parse(facts.created);
  if (conversation.mode !== ConversationMode.Assistant) {
    return true;
  }
  const event = await creationEvent(store, silo,
    `assistant-${conversation.assistantId}`, AssistantEventType.Created);
  const assistant = sessionAssistantSchema.parse(event.data);
  const input = { conversation, assistantKind: assistant.kind,
    requestedMode: facts.message?.executionMode, memoryEnabled: true };
  const configuration = sessionConfiguration(input);
  // Keep shared and routine output private even when its report claims personal settings.
  return configuration.memory !== SessionMemory.Personal;
}

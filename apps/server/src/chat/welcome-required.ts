import { conversationCreatedDataSchema, sessionAssistantSchema,
  sessionConfiguration } from '@opencrane/events';
import { surveyHistory } from '../onboarding/history.ts';
import type { ChatOptions } from './access.ts';
import { creationEvent } from './private-session.ts';

export type WelcomeRefusalReason = 'welcome_required';

export class WelcomeRequired extends Error {
  readonly reason: WelcomeRefusalReason = 'welcome_required';
}

/** Require a completed welcome in personal chats and return whether the member owns this chat and assistant. */
export async function requirePersonalWelcome(options: Pick<ChatOptions, 'store' | 'silo'>,
  memberId: string, conversationId: string): Promise<boolean> {
  const event = await creationEvent(options.store, options.silo,
    `conversation-${conversationId}`, 'conversation.created');
  const conversation = conversationCreatedDataSchema.parse(event.data);
  if (conversation.mode !== 'agent_session') {
    return false;
  }
  const assistantEvent = await creationEvent(options.store, options.silo,
    `assistant-${conversation.assistantId}`, 'assistant.created');
  const assistant = sessionAssistantSchema.parse(assistantEvent.data);
  const input = { conversation, assistantKind: assistant.kind, memoryEnabled: false };
  const configuration = sessionConfiguration(input);
  if (configuration.kind !== 'personal') {
    return false;
  }
  // Refuse before saving a message, so no computer or Memory work can start.
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion) throw new WelcomeRequired();
  return assistant.ownerId === memberId && conversation.createdBy === memberId &&
    conversation.payingGroupId === undefined;
}

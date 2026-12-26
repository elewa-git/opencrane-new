/** @file Check that personal chat may begin before Server saves the first message. */
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events/session-configuration';
import { surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people/group-options';
import { creationEvent } from '@opencrane/conversations/private-session';

/** Identify the refusal that sends a member back to an unfinished welcome. */
export type WelcomeRefusalReason = 'welcome_required';

/** Stop a personal chat before any work starts if welcome is incomplete. */
export class WelcomeRequired extends Error {
  /** Let the caller recognise an unfinished welcome without reading the error message. */
  readonly reason: WelcomeRefusalReason = 'welcome_required';
}

/** Require a completed welcome and identify the member's own assistant for a plan choice. */
export async function requirePersonalWelcome(options: Pick<ChatOptions, 'store' | 'silo'>,
  memberId: string, conversationId: string): Promise<string | undefined> {
  const event = await creationEvent(options.store, options.silo,
    `conversation-${conversationId}`, 'conversation.created');
  const conversation = conversationCreatedDataSchema.parse(event.data);
  if (conversation.mode !== 'agent_session') {
    return undefined;
  }
  const assistantEvent = await creationEvent(options.store, options.silo,
    `assistant-${conversation.assistantId}`, 'assistant.created');
  const assistant = sessionAssistantSchema.parse(assistantEvent.data);
  const input = { conversation, assistantKind: assistant.kind, memoryEnabled: false };
  const configuration = sessionConfiguration(input);
  if (configuration.kind !== 'personal') {
    return undefined;
  }
  // Refuse before saving a message, so no computer or Memory work can start.
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion) throw new WelcomeRequired();
  if (assistant.ownerId !== memberId || conversation.createdBy !== memberId ||
      conversation.payingGroupId !== undefined) return undefined;
  return conversation.assistantId;
}

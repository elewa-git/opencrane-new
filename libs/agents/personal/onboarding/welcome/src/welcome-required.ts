/** @file Check that personal chat may begin before Server saves the first message. */
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { AssistantEventType, sessionAssistantSchema } from '@opencrane/events-agents';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import {
  WelcomeRefusal,
  type WelcomeRefusalReason,
} from '@opencrane/protocol-agents-welcome/types';

/** Stop a personal chat before any work starts if welcome is incomplete. */
export class WelcomeRequired extends Error
{
  /** Let the caller recognise an unfinished welcome without reading the error message. */
  readonly reason: WelcomeRefusalReason = WelcomeRefusal.Required;
}

// A routine or a shared child session can also use a member’s own assistant.
const personalSession = 'personal' satisfies ReturnType<typeof sessionConfiguration>['kind'];

/** Require a completed welcome and identify the member's own assistant for a plan choice. */
export async function requirePersonalWelcome(options: Pick<ChatOptions, 'store' | 'silo'>,
  memberId: string, conversationId: string): Promise<string | undefined>
{
  const event = await creationEvent(options.store, options.silo,
    `conversation-${conversationId}`, ConversationEventType.Created);
  const conversation = conversationCreatedDataSchema.parse(event.data);
  if (conversation.mode !== ConversationMode.Assistant) {
    return undefined;
  }
  const assistantEvent = await creationEvent(options.store, options.silo,
    `assistant-${conversation.assistantId}`, AssistantEventType.Created);
  const assistant = sessionAssistantSchema.parse(assistantEvent.data);
  const input = { conversation, assistantKind: assistant.kind, memoryEnabled: false };
  const configuration = sessionConfiguration(input);
  if (configuration.kind !== personalSession) {
    return undefined;
  }
  // Refuse before saving a message, so no computer or Memory work can start.
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion)
    throw new WelcomeRequired();
  if (assistant.ownerId !== memberId || conversation.createdBy !== memberId ||
      conversation.payingGroupId !== undefined)
    return undefined;
  return conversation.assistantId;
}

/**
 * @file Check the chosen assistant and paying team before a member starts an assistant
 * conversation.
 */
import { z } from 'zod';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { memberAuthorisation } from '@opencrane/authz/members';
import { PayingGroupRefused } from '@opencrane/people-access/paying-group';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';

const assistantFields = { kind: true, payingGroupId: true } as const;
const selectedAssistantFields = sessionAssistantSchema.pick(assistantFields);
const kindField = { kind: z.string() };
const assistantDetails = selectedAssistantFields.extend(kindField);

/** Check permission before reading the assistant and refuse a different paying group. */
export async function assistantCreationDetails(options: ChatOptions, memberId: string,
  input: { assistantId: string; payingGroupId?: string | undefined }, deadline?: number) {
  const authorisation = memberAuthorisation(options.binding);
  const permission = await authorisation.actsFor(memberId, input.assistantId);
  if (!permission.allowed) {
    throw new ChatRefused('Assistant refused');
  }
  const assistant = await creationEvent(options.store, options.silo,
    `assistant-${input.assistantId}`, 'assistant.created', deadline);
  const details = assistantDetails.parse(assistant.data);
  const sessionInput = { conversation: input, assistantKind: details.kind,
    assistantPayingGroupId: details.payingGroupId, memoryEnabled: false };
  const configuration = sessionConfiguration(sessionInput);
  if (configuration.assistantPayerRequired && !configuration.payerMatchesAssistant) {
    throw new PayingGroupRefused('Paying group must match the assistant');
  }
  return details;
}

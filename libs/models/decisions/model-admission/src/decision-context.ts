/** @file Check that the requester, assistant and payer behind a turn are still valid. */
import { sha256HexOfJson } from '@opencrane/events-digest';
import { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { type BudgetActor } from '@opencrane/budgets-actor';
import { authorityHistoryReader, currentAuthority } from '@opencrane/authz-checks/authority';
import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { groupMembership } from '@opencrane/people-access/paying-group';
import { ModelRequestRefused as RequestRefused } from '@opencrane/budgets-replay';
import type { ModelCall } from '@opencrane/budgets-replay/types';
import { priceTableId } from '@opencrane/models-pricing';
import type { DecisionIdentity } from './decision-identity.schema.ts';
import type { DecisionContextAccess } from './models/decision-access.model.ts';

const optionalText = z.string().optional().catch(undefined);
const savedPayer = sessionAssistantSchema.shape.payingGroupId.catch(undefined);
const assistantBinding = z.object({
  kind: sessionAssistantSchema.shape.kind.optional().catch(undefined),
  payingGroupId: savedPayer,
});
/** Read who owns a conversation and which assistant and payer it was started with. */
export const conversationBinding = z.object({
  assistantId: z.string(),
  createdBy: optionalText,
  contextKind: optionalText,
  payingGroupId: savedPayer,
});
const turnPayer = sessionAssistantSchema.pick({ payingGroupId: true }).required();

/** Match current membership and access to the session's original assistant and payer. */
export async function decisionContext(actor: BudgetActor, binding: Binding,
  identity: DecisionIdentity, access: DecisionContextAccess): Promise<ModelCall> {
  const { computer, turnToken, liveSequence } = identity;
  const { fresh, conversation, turn, resourceType, resourceId, grants } = access;
  const authorisation = memberAuthorisation(binding);
  const permission = await authorisation.check(turnToken.requester, 'member');
  if (binding.silo !== actor.silo) {
    throw new AuthorityRefused('Membership unavailable or refused');
  }
  if (permission.status === 'unavailable') {
    throw new Error('Current authority unavailable');
  }
  if (!permission.allowed) {
    throw new AuthorityRefused('Membership unavailable or refused');
  }
  const readAuthorityHistory = authorityHistoryReader(actor.store, fresh);
  const assistantRead = readAuthorityHistory(`assistant-${computer.assistant}`);
  const authorityRead = currentAuthority(actor.store, binding, turnToken.requester,
    computer.assistant, turnToken.conversation, resourceType, resourceId, fresh, conversation,
    grants, undefined, readAuthorityHistory);
  const [assistants, authority] = await Promise.all([assistantRead, authorityRead]);
  const assistant = assistants.find(isAssistantCreated);
  if (!assistant) {
    throw new Error('Assistant refused');
  }
  const created = conversation.find(isConversationCreated);
  const chat = created && readEventFields(created.event, conversationBinding).data;
  if (!chat || chat.assistantId !== computer.assistant || conversation.some(isConversationClosed))
    throw new Error('Conversation refused');
  const payingGroupId = requirePayingGroupId(turn);
  const source = readEventFields(assistant.event, assistantBinding);
  if (!source.success)
    throw source.error;
  if (source.data.kind === sessionAssistantSchema.shape.kind.enum.team)
  {
    const sharedChild = chat.contextKind === 'shared_child';
    if (!sharedChild && chat.createdBy !== turnToken.requester)
      throw new Error('Private requester refused');
    requireSessionPayer(source.data, chat, payingGroupId);
    fresh.include(`team-${payingGroupId}`);
    await groupMembership(
      actor.store, actor.silo, turnToken.requester, payingGroupId,
        { binding, deadline: fresh.deadline });
  }
  const facts = [computer, turnToken, assistant.sequence, liveSequence,
    turn.sequence, permission.allowed, authority, payingGroupId];
  const contextDigest = sha256HexOfJson(facts);
  return {
    model: turnToken.model,
    payingGroupId,
    priceTableId,
    computerId: computer.computer,
    generation: computer.generation,
    assistantId: computer.assistant,
    requesterId: turnToken.requester,
    conversationId: turnToken.conversation,
    turnId: turnToken.turn,
    threadId: turnToken.thread,
    contextDigest,
  };
}

/** Keep the specific refusal for an absent or unreadable payer on an older start. */
function requirePayingGroupId(turn: StoredEvent)
{
  const payer = readEventFields(turn.event, turnPayer);
  if (!payer.success)
    throw new RequestRefused(
      'Paying group unavailable; ask an Owner or Admin to configure work attribution');
  return payer.data.payingGroupId;
}

/** Keep a shared assistant's spending tied to the same group throughout the session. */
function requireSessionPayer(assistant: z.infer<typeof assistantBinding>,
  chat: z.infer<typeof conversationBinding>, payingGroupId: string)
{
  const sessionInput = {
    conversation: { payingGroupId: chat.payingGroupId },
    assistantKind: assistant.kind,
    assistantPayingGroupId: assistant.payingGroupId,
    memoryEnabled: false,
  };
  const configuration = sessionConfiguration(sessionInput);
  if (configuration.assistantPayerRequired &&
      (!configuration.payerMatchesAssistant || chat.payingGroupId !== payingGroupId))
    throw new RequestRefused('Shared payer binding mismatch');
}

/** Recognise the record that names the assistant's kind and payer. */
function isAssistantCreated(row: StoredEvent) {
  return row.event.type === 'assistant.created';
}
/** Recognise the record that names a conversation's creator and assistant. */
export function isConversationCreated(row: StoredEvent) {
  return row.event.type === 'conversation.created';
}
/** Recognise a conversation that accepts no more work. */
function isConversationClosed(row: StoredEvent) {
  return row.event.type === 'conversation.closed';
}

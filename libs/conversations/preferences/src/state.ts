/**
 * @file Save a member's archive choice or read position and report how far the change has spread.
 *
 * The chat preference route calls these functions. Each choice belongs to one period of
 * membership, so it never carries over when someone leaves and rejoins.
 */
import { z } from 'zod';

import { conversationAccessFence } from '@opencrane/authz-checks/authority';
import { activeChatMember } from '@opencrane/conversations-participation/active-member';
import { conversationParticipation } from '@opencrane/conversations-participation/access';
import { inheritedChildSubjects } from '@opencrane/conversations-participation/children';
import { ChatConflict } from '@opencrane/conversations-writes';
import {
  privateSessionCreation,
  requirePrivateReader,
} from '@opencrane/conversations-sessions-access/private';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { conversationPreferenceSubject } from '@opencrane/events-conversations/identity';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { DirectAction } from '@opencrane/protocol-conversations-list/preferences';

import type { PreferenceCommand, PreferenceJoin } from './state.types.ts';
import { preferenceData } from './preference.validators.ts';
import { stateFacts } from './saved-preferences.infra.ts';
import { preferenceEvent, preferenceId, verifyRetry } from './preference-event.logic.ts';
import { verifyRead } from './read-position.procedure-step.ts';

const preferenceDeadlineMs = 10_000;
const maximumAttempts = 3;
const joinChanged = 'Conversation join changed';

const projection = chatChangeSchema.shape.projection.shape;

/** Check membership, the current join and private session access before a write or retry. */
async function preferenceWriteAccess(
  options: ChatOptions,
  join: PreferenceJoin,
  session: Awaited<ReturnType<typeof privateSessionCreation>> | undefined,
  inheritedSubjects: string[],
  deadline: number,
)
{
  const { memberId, conversationId, joinEventId } = join;
  const subjects = [`member-${memberId}`, `participation-${conversationId}`, ...inheritedSubjects];
  if (session) {
    subjects.push(`assistant-${session.created.assistantId}`);
    if (session.assistant.kind === AssistantKind.Team)
      subjects.push(`team-${session.assistant.ownerId}`);
  }
  const fresh = await conversationAccessFence(options.store, performance.now(), subjects, deadline);
  await activeChatMember(options, memberId, fresh);
  const current = await conversationParticipation(options, memberId, conversationId, fresh.deadline);
  if (current.joinEventId !== joinEventId)
    throw new ChatConflict(joinChanged);
  if (session)
    await requirePrivateReader(options, memberId, session);
  await fresh();
  return fresh;
}

/** Save a validated preference for the signed-in member. Retry only stream conflicts. */
export async function stateCommand(
  options: ChatOptions,
  memberId: string,
  conversationId: string,
  input: PreferenceCommand,
)
{
  const deadline = performance.now() + preferenceDeadlineMs;
  const access = await conversationParticipation(options, memberId, conversationId, deadline);
  if (access.joinEventId !== input.joinEventId)
    throw new ChatConflict(joinChanged);
  let session: Awaited<ReturnType<typeof privateSessionCreation>> | undefined;
  if (access.created.mode === ConversationMode.Assistant && !('contextKind' in access.created)) {
    session = await privateSessionCreation(options, conversationId, access.creation.event);
    await requirePrivateReader(options, memberId, session);
  }
  if (input.action === DirectAction.Read) {
    await verifyRead(options, conversationId, input, access.historyPosition, deadline);
  }
  const inheritedSubjects = inheritedChildSubjects(access);
  const join: PreferenceJoin = { conversationId, memberId, joinEventId: input.joinEventId };
  const event = preferenceEvent(options, join, input);
  for (let attempt = 0; attempt < maximumAttempts; attempt++) {
    const facts = await stateFacts(options, join, input.id, deadline);
    let previous: StoredEvent | undefined;
    if (facts.previous !== undefined) {
      previous = await options.store.readEvent(facts.previous, deadline);
      verifyRetry(previous, event);
    }
    if (!previous && input.action === DirectAction.Archive &&
        input.expectedArchivePosition !== facts.archive.position &&
        input.archived !== facts.archive.archived) {
      throw new ChatConflict('Archive choice changed');
    }
    const fresh = await preferenceWriteAccess(options, join, session, inheritedSubjects, deadline);
    if (previous)
      return { status: AppendStatus.Appended, sequence: previous.sequence } satisfies AppendResult;
    const command = {
      event,
      expectedSequence: facts.sequence,
      historyChecked: true as const,
      deadline: fresh.deadline,
    };
    const result = await options.store.append(command);
    if (result.status === AppendStatus.Conflict)
      continue;
    if (result.status === AppendStatus.Appended) {
      const saved = await options.store.readEvent(result.sequence, deadline);
      verifyRetry(saved, event);
    }
    return result;
  }
  throw new ChatConflict('Preference changed; retry the original command');
}

/** Return progress only for a saved choice belonging to this member and join. */
export async function stateChange(
  options: ChatOptions,
  memberId: string,
  conversationId: string,
  commandId: string,
  joinEventId: string,
)
{
  const deadline = performance.now() + preferenceDeadlineMs;
  const join: PreferenceJoin = { conversationId, memberId, joinEventId };
  const facts = await stateFacts(options, join, commandId, deadline);
  if (facts.previous === undefined)
    return undefined;
  const saved = await options.store.readEvent(facts.previous, deadline);
  const event = saved.event;
  const data = preferenceData.parse(event.data);
  if (event.id !== preferenceId(options.silo, memberId, commandId) ||
      event.silo !== options.silo || event.subject !== conversationPreferenceSubject(memberId) ||
      event.commandId !== commandId || event.principal?.kind !== PrincipalKind.Human ||
      event.principal.id !== memberId || data.memberId !== memberId ||
      data.conversationId !== conversationId || data.joinEventId !== joinEventId)
    return undefined;
  const checkpoint = await options.db.query<{ sequence: string }>(
    "SELECT sequence FROM projection_checkpoints WHERE name='conversations'");
  const applied = Number(checkpoint.rows[0]?.sequence) >= saved.sequence;
  const content = applied ? projection.content.enum.current : projection.content.enum.applying;
  return {
    status: AppendStatus.Appended,
    conversationId,
    commandId,
    type: event.type,
    sequence: saved.sequence,
    projection: { content, iam: projection.iam.enum.current },
  } satisfies z.output<typeof chatChangeSchema>;
}

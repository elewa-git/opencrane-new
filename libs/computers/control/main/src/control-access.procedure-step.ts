/** @file Check that a requester may control a computer and that nothing has changed since. */
import type { z } from 'zod';

import { ChatStream } from '@opencrane/events-conversations/identity';
import { PermissionStatus } from '@opencrane/authz/models/permission-status';
import { ConversationRelation } from '@opencrane/conversations-participation/models/access-request';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { readyIdentity } from '@opencrane/computers-control-leases/commands';
import { ControlFailure } from '@opencrane/computers-control-leases/types';
import { viewAccess } from '@opencrane/computers-viewing/access';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { writeChatAccess } from '@opencrane/conversations-participation/access';
import { privateSessionCreation, writePrivateSession } from '@opencrane/conversations-sessions-access/private';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { PrincipalKind } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

import type { takeComputer } from './computer-control-facts.logic.ts';
import type { ControlRequest } from './models/control-request.model.ts';
import type { RequestValidation } from './control.types.ts';
import { controlDesktopAccess, sharedDesktopResource } from './takeover-desktop-access.ts';
import { ControlConflict, ControlUnavailable } from './takeover-errors.ts';

/** Watch the streams that can invalidate a refusal before recording it. */
export async function refusalAccess(options: ChatOptions, memberId: string, input: ControlRequest,
  chat: ChatFacts, facts: ReturnType<typeof takeComputer> | undefined)
{
  const subjects: string[] = [];
  if (chat.created?.['mode'] === ConversationMode.Assistant) {
    const session = await privateSessionCreation(options, input.conversationId);
    subjects.push(`assistant-${session.created.assistantId}`);
    if (session.assistant.kind === AssistantKind.Team)
      subjects.push(`team-${session.assistant.ownerId}`);
    if (session.created.payingGroupId)
      subjects.push(`team-${session.created.payingGroupId}`);
  }
  const ready = readyIdentity.safeParse(facts?.lifecycle?.event.data);
  if (ready.success)
    subjects.push(grantStream(sharedDesktopResource, ready.data.computerId));
  const accessRequest = { memberId, conversationId: input.conversationId };
  const fresh = await writeChatAccess(options, accessRequest);
  fresh.include(...subjects);
  await fresh();
  return fresh;
}

/** Check the session, desktop permission and requester together. */
export async function controlAccess(options: ChatOptions, memberId: string, input: ControlRequest,
  ready: z.infer<typeof readyIdentity>, validation: RequestValidation)
{
  const { chat, store, authority } = validation;
  const assistantId = ready.assistantId;
  // Load access history before opening the short write check.
  const accessRequest = { memberId, conversationId: input.conversationId,
    relation: ConversationRelation.Post, deadline: authority.deadline };
  await viewAccess(options, memberId, input.conversationId);
  const teamFresh = await writePrivateSession(options, memberId, input.conversationId, false);
  const fresh = await writeChatAccess(options, accessRequest);
  fresh.include(`assistant-${assistantId}`, grantStream(sharedDesktopResource, ready.computerId));
  const bounded = { ...options, deadline: fresh.deadline };
  const desktop = await controlDesktopAccess(bounded, memberId, input.conversationId, ready.computerId);
  const auth = memberAuthorisation(options.binding);
  const assistantPermission = await auth.actsFor(memberId, assistantId);
  if (assistantPermission.status === PermissionStatus.Unavailable)
    throw new ControlUnavailable(ControlFailure.Unavailable);
  if (!assistantPermission.allowed)
    throw new ChatRefused('Assistant refused');
  const desktopPermission = await auth.controlDesktop(
    memberId, input.conversationId, ready.computerId, desktop.receipts);
  if (desktopPermission.status === PermissionStatus.Unavailable)
    throw new ControlUnavailable(ControlFailure.Unavailable);
  if (!desktopPermission.allowed) {
    throw new ChatRefused('Desktop refused');
  }
  await teamFresh?.();
  await desktop.fresh();
  await fresh();
  await confirmRequest(store, options.silo, input.conversationId, chat.sequence,
    fresh.deadline);
  await desktop.fresh();
  await teamFresh?.();
  await fresh();
}

/** Reject later chat changes that invalidate the reviewed request. */
export async function confirmRequest(store: EventStore, silo: string, conversationId: string,
  sequence: number, deadline: number)
{
  const subject = `${ChatStream.Conversation}-${conversationId}`;
  const latest = await store.head(subject, deadline, true);
  if (latest <= sequence)
    return;
  for await (const row of store.readStream(subject, sequence + 1, deadline, true)) {
    if (row.sequence > latest)
      break;
    const details = eventFields(row.event);
    if (row.event.silo !== silo || row.event.type === ConversationEventType.Closed ||
        (row.event.type === ConversationEventType.MessagePosted
          && details['authorKind'] === PrincipalKind.Human)) {
      throw new ControlConflict(ControlFailure.Conflict);
    }
  }
}

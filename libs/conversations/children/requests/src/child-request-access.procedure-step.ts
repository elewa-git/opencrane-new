/** @file Decide whether the requester, assistant and audience may take part in a side chat. */
import { z } from 'zod';

import { ChatStream } from '@opencrane/events-conversations/identity';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationRelation } from '@opencrane/conversations-participation/models/access-request';
import { groupMembership } from '@opencrane/people-access/paying-group';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { authorityDeadline } from '@opencrane/authz-checks/authority-deadline';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import { AssistantEventType, sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { chatAccess } from '@opencrane/conversations-participation/access';
import {
  creationEvent,
  sharedAssistantAuthority,
  sharedAssistantRead,
} from '@opencrane/conversations-sessions-access/private';
import { participationClosed } from '@opencrane/conversations-participation';
import { ConversationMode } from '@opencrane/events-conversations/modes';

import type { ChildRequestOptions as Options } from './child-requests.types.ts';
import {
  ChildRequestClosed, ChildRequestFailed, ChildRequestMessage, refused,
} from './child-request-refusals.logic.ts';
import type { Loaded } from './models/loaded-request.model.ts';

const assistantPayer = sessionAssistantSchema.pick({ kind: true, payingGroupId: true });

const assistantSchema = assistantPayer.extend({
  kind: z.literal(AssistantKind.Team), payingGroupId: z.string(),
});

/** Wait for a retry after a saved failure. */
function requireUnfailed(loaded: Loaded) {
  if (loaded.failed) throw new ChildRequestFailed('Child request failed');
}

/** Check the assistant, paying group and each person’s access to the original message. */
export async function check(options: Options, memberId: string, loaded: Loaded,
  audience: string[], writing = true)
{
  const { input, source } = loaded;
  const subjects = [`member-${memberId}`, `${ChatStream.Participation}-${input.conversationId}`];
  for (const participantId of audience) subjects.push(`member-${participantId}`);
  let fresh: Awaited<ReturnType<typeof authorityFence>> | undefined;
  if (writing)
    fresh = await authorityFence(options.store, performance.now(), subjects);
  const deadline = fresh?.deadline ?? authorityDeadline(performance.now());
  const assistantEvent = await creationEvent(options.store, options.silo,
    `assistant-${input.assistantId}`, AssistantEventType.Created, deadline);
  const assistant = assistantSchema.safeParse(assistantEvent.data);
  if (!assistant.success)
    refused();
  const configuration = sessionConfiguration({ conversation: input, assistantKind: assistant.data.kind,
    assistantPayingGroupId: assistant.data.payingGroupId, memoryEnabled: false });
  if (!configuration.payerMatchesAssistant)
    refused();
  if (fresh) {
    await sharedAssistantAuthority(options, memberId, input.assistantId, input.payingGroupId, fresh);
  } else {
    await sharedAssistantRead(options, memberId, input.assistantId, assistantEvent);
    await groupMembership(options.store, options.silo, memberId,
      input.payingGroupId, { binding: options.binding, deadline });
  }
  const initialJoins: ChildRequest['initialJoins'] = [];
  for (const participantId of audience) {
    const request = { memberId: participantId, conversationId: input.conversationId,
      relation: ConversationRelation.Post, deadline };
    const access = await chatAccess(options, request);
    if (access.mode !== ConversationMode.Group || !access.joinEventId ||
        access.joinPosition >= source.sequence)
      refused();
    initialJoins.push({ participantId, parentJoinEventId: access.joinEventId,
      parentJoinPosition: access.joinPosition });
  }
  // Reveal closure only after checking current access and source visibility.
  await requireOpenParent(options, loaded, deadline);
  await fresh?.();
  requireUnfailed(loaded);
  return { initialJoins, fresh };
}

/** Check for a close in either the conversation or its participation history. */
async function requireOpenParent(options: Options, loaded: Loaded, deadline: number)
{
  if (loaded.closed || await participationClosed(options.store, options.silo,
    loaded.input.conversationId, deadline)) {
    throw new ChildRequestClosed(ChildRequestMessage.Closed);
  }
}

/**
 * @file Compare a repeated side conversation request with what was saved the first time.
 *
 * A retry may only reuse a saved event when the person, choices and content all match.
 */
import { isDeepStrictEqual } from 'node:util';

import { ChatStream } from '@opencrane/events-conversations/identity';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { childRequestedEventSchema } from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { PrincipalKind } from '@opencrane/events-envelope';

import type { ChildRequestOptions as Options } from './child-requests.types.ts';
import {
  ChildRequestChanged, ChildRequestMessage, refused,
} from './child-request-refusals.logic.ts';
import { stageId } from './child-request-source.procedure-step.ts';
import type { Loaded } from './models/loaded-request.model.ts';

/** Match the request to the choices saved for this source message. */
export function savedIntent(options: Options, memberId: string, loaded: Loaded)
{
  if (!loaded.intent)
    refused();
  const parsed = childRequestedEventSchema.safeParse(loaded.intent.event);
  if (!parsed.success)
    refused();
  const data = parsed.data.data;
  const { input, source } = loaded;
  /** Identify the person named in the original join. */
  function participantId(join: ChildRequest['initialJoins'][number])
  {
    return join.participantId;
  }
  const people = data.initialJoins.map(participantId);
  const audience = [...input.participantIds].sort();
  if (parsed.data.silo !== options.silo || data.createdBy !== memberId ||
      data.sourceMessageId !== input.sourceMessageId || data.sourcePosition !== source.sequence ||
      data.assistantId !== input.assistantId || data.payingGroupId !== input.payingGroupId ||
      data.allowanceBoundCents !== input.allowanceBoundCents ||
      data.childConversationId !== stageId(options, input, 'child') ||
      data.firstInputId !== stageId(options, input, 'child-input') ||
      !isDeepStrictEqual(people, audience))
    throw new ChildRequestChanged(ChildRequestMessage.Changed);
  return { row: loaded.intent, data };
}

/** Reject an earlier event that belongs to a different request or author. */
export function verifySaved(row: StoredEvent, expected: StoredEvent['event'])
{
  const saved = row.event;
  if (saved.id !== expected.id || saved.commandId !== expected.commandId ||
      saved.silo !== expected.silo || saved.subject !== expected.subject ||
      saved.type !== expected.type || saved.source !== expected.source || saved.report ||
      !isDeepStrictEqual(saved.principal, expected.principal) ||
      !isDeepStrictEqual(saved.data, expected.data))
    throw new ChildRequestChanged(ChildRequestMessage.Changed);
}

/** Link the side chat to the exact parent message and request. */
export function childCreation(intent: ReturnType<typeof savedIntent>)
{
  const data = intent.data;
  const candidate = { conversationId: data.childConversationId,
    mode: ConversationMode.Assistant, contextKind: sharedChildContext, createdBy: data.createdBy,
    assistantId: data.assistantId, payingGroupId: data.payingGroupId, initialJoins: data.initialJoins,
    origin: { parentConversationId: data.conversationId, sourceMessageId: data.sourceMessageId,
      sourcePosition: data.sourcePosition, intentEventId: intent.row.event.id,
      intentPosition: intent.row.sequence, requestId: data.requestId, firstInputId: data.firstInputId } };
  return conversationCreatedDataSchema.parse(candidate);
}

/** Check the saved creator and original audience before reusing this chat. */
export function verifyCreation(options: Options, memberId: string, loaded: Loaded,
  intent: ReturnType<typeof savedIntent>, previous: StoredEvent)
{
  const id = stageId(options, loaded.input, 'child-created');
  const expected = serverEvent({ ...previous.event, id, commandId: id, silo: options.silo,
    subject: `${ChatStream.Conversation}-${intent.data.childConversationId}`,
    type: ConversationEventType.Created,
    data: childCreation(intent),
    principal: { kind: PrincipalKind.Human, id: memberId } });
  verifySaved(previous, expected);
}

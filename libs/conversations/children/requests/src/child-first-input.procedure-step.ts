/** @file Copy the parent message into the side conversation as its first input, once only. */
import { isDeepStrictEqual } from 'node:util';

import { ChatStream } from '@opencrane/events-conversations/identity';
import { PrincipalKind } from '@opencrane/events-envelope';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ConversationRelation } from '@opencrane/conversations-participation/models/access-request';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { chatHistory, ChatConflict } from '@opencrane/conversations-writes';
import { conversationParticipation } from '@opencrane/conversations-participation/access';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import { participationClosed } from '@opencrane/conversations-participation';

import type {
  ChildRequestInput,
  ChildRequestOptions as Options,
  ChildWrite,
} from './child-requests.types.ts';
import {
  ChildRequestClosed, ChildRequestChanged, ChildRequestMessage, refused,
} from './child-request-refusals.logic.ts';
import { load } from './child-request-source.procedure-step.ts';
import { check } from './child-request-access.procedure-step.ts';
import { savedIntent, verifySaved, verifyCreation } from './saved-child-request.logic.ts';
import { save } from './child-requests.ts';

/** Keep a failure to read the original text separate from an access refusal. */
function inputText(data: MessagePostedData) {
  try {
    return conversationUtteranceSchema.parse(data);
  } catch (cause) {
    // Keep malformed source data retryable; it is not a proven access refusal.
    throw new ChatConflict('Child input unavailable', { cause });
  }
}

/** Verify creation, access and any earlier copy of the source message. */
export async function checkedChildInput(options: Options, memberId: string, value: ChildRequestInput)
{
  const loaded = await load(options, memberId, value);
  const intent = savedIntent(options, memberId, loaded);
  const { childConversationId, firstInputId } = intent.data;
  const rows = await chatHistory(options.store, options.silo, childConversationId);
  const creation = rows[0];
  if (!creation)
    refused();
  verifyCreation(options, memberId, loaded, intent, creation);
  for (const row of rows) {
    if (row.event.type === ConversationEventType.Closed)
      throw new ChildRequestClosed(ChildRequestMessage.Closed);
  }
  const checked = await check(options, memberId, loaded, [memberId]);
  const fresh = checked.fresh;
  if (!fresh)
    throw new Error('Child write check unavailable');
  fresh.include(`${ChatStream.Participation}-${childConversationId}`);
  await conversationParticipation(options, memberId, childConversationId,
    fresh.deadline, ConversationRelation.Post);
  if (await participationClosed(options.store, options.silo, childConversationId,
    fresh.deadline)) {
    throw new ChildRequestClosed(ChildRequestMessage.Closed);
  }
  const source = messagePostedDataSchema.parse(loaded.source.event.data);
  const text = inputText(source);
  const data = {
    conversationId: childConversationId, authorId: memberId,
    authorKind: PrincipalKind.Human, contentType: source.contentType,
  } satisfies Omit<MessagePostedData, 'utterance'>;
  /** Check the saved text as well as the identity of the first input. */
  function verifyInput(row: StoredEvent, expected: StoredEvent['event'])
  {
    const parsed = messagePostedDataSchema.safeParse(row.event.data);
    if (!parsed.success || inputText(parsed.data) !== text ||
        !isDeepStrictEqual(row.event.correlation, {})) {
      throw new ChildRequestChanged('Child input changed');
    }
    // Compare the copied prose and identity with the reviewed source.
    const expectedData = { ...data, utterance: text };
    verifySaved(row, { ...expected, data: expectedData });
  }
  /** Find the original copy of the parent message. */
  function isFirstInput(row: StoredEvent)
  {
    return row.event.id === firstInputId;
  }
  const previous = rows.find(isFirstInput);
  const subject = `${ChatStream.Conversation}-${childConversationId}`;
  if (previous) {
    const expected = serverEvent({ ...previous.event, id: firstInputId, commandId: firstInputId,
      subject, silo: options.silo, type: ConversationEventType.MessagePosted, data,
      principal: { kind: PrincipalKind.Human, id: memberId } });
    verifyInput(previous, expected);
    await fresh();
  }
  return { loaded, intent, rows, creation, previous, subject, data, text, fresh, verifyInput };
}

/** Copy the source message only once after checking the requester’s access. */
export async function addChildFirstInput(options: Options, memberId: string, value: ChildRequestInput)
{
  const checked = await checkedChildInput(options, memberId, value);
  if (checked.previous)
    return checked.previous;
  const { intent, subject, creation, fresh, verifyInput } = checked;
  const data = { ...checked.data, utterance: checked.text };
  const write: ChildWrite = {
    id: intent.data.firstInputId,
    subject,
    type: ConversationEventType.MessagePosted,
    data,
    sequence: creation.sequence,
    fresh,
    verify: verifyInput,
  };
  return save(options, memberId, write);
}

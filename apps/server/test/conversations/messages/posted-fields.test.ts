/** @file Keep attachment limits and the choice of requests for turn cleanup stable. */
import { assert, it } from 'vitest';
import { z } from 'zod';
import { postedInputs } from '@opencrane/conversations/closure-history';
import { chatInput, InvalidChatRequest, readChatCommand } from '@opencrane/conversations-commands';
import { serverEvent } from '@opencrane/event-store';

const request = { id: 'post_1', conversationId: 'chat_1', text: 'Hello' };
const person = 'human';
const assistant = 'agent';
const service = 'system';
const posted = 'message.posted';
const closed = 'conversation.closed';

function checkAttachments()
{
  const attachmentIds: string[] = [];
  for (let index = 0; index < 100; index++)
    attachmentIds.push(`file_${index}`);
  const one = { ...request, text: '', attachmentIds: ['file_1'] };
  const full = { ...request, attachmentIds };
  for (const input of [request, one, full]) {
    const accepted = chatInput.safeParse(input);
    assert.isTrue(accepted.success);
    assert.deepEqual(accepted.data, input);
  }

  const tooMany = { ...request, attachmentIds: [...attachmentIds, 'extra'] };
  const empty = { ...request, attachmentIds: [] };
  const missingText = { ...request, text: '' };
  for (const input of [tooMany, empty, missingText]) {
    const refused = chatInput.safeParse(input);
    assert.isFalse(refused.success);
  }
}

function savedRow(sequence: number, type: string, authorKind: string)
{
  const data = { authorKind, earlierField: true };
  const fields = { silo: 'test', subject: 'conversation-chat_1', type, data };
  const event = serverEvent(fields);
  return { event, sequence };
}

function checkRequests()
{
  const first = savedRow(1, posted, person);
  const reply = savedRow(2, posted, assistant);
  const notice = savedRow(3, posted, service);
  const last = savedRow(4, posted, person);
  const closure = savedRow(5, closed, person);
  const inputs = postedInputs([first, reply, notice, last, closure]);
  assert.deepEqual(inputs, [first, last]);
}

function readInvalidAuthor()
{
  const invalid = savedRow(1, posted, 'computer');
  postedInputs([invalid]);
}

function checkInvalidAuthor()
{
  assert.throws(readInvalidAuthor, z.ZodError);
}

it('accepts an omitted list or one to 100 attachments on a post', checkAttachments);
it('selects only human posts and keeps their order during cleanup', checkRequests);
it('refuses a damaged post with an invalid author during cleanup', checkInvalidAuthor);

const memberId = 'member_1';
const chatId = 'chat_1';
const textPost = { id: 'request_1', text: ' Hello ' };
const offerId = 'a'.repeat(64);

/** Read a plan offer from the request without copying it into the saved message. */
function checkPlanChoice()
{
  const planned = { ...textPost, useChatGptPlan: true, chatGptPlanOfferId: offerId };
  const parsed = readChatCommand(planned, memberId, chatId);
  assert.isTrue(parsed.useChatGptPlan);
  assert.strictEqual(parsed.offerId, offerId);
  assert.deepEqual(parsed.input, { id: textPost.id, conversationId: chatId, text: 'Hello' });
}

function readOfferWithoutChoice()
{
  const unconfirmed = { ...textPost, chatGptPlanOfferId: offerId };
  readChatCommand(unconfirmed, memberId, chatId);
}

function choosePlanOnStop()
{
  const stop = { id: 'stop_1', stopTurnId: 'turn_1', useChatGptPlan: true };
  readChatCommand(stop, memberId, chatId);
}

function readInvalidOffer()
{
  const invalid = { ...textPost, useChatGptPlan: true, chatGptPlanOfferId: 'raw' };
  readChatCommand(invalid, memberId, chatId);
}

function repeatConversationId()
{
  const duplicate = { ...textPost, conversationId: chatId };
  readChatCommand(duplicate, memberId, chatId);
}

function checkInvalidChoices()
{
  const missingChoice = 'Personal plan offer requires an explicit choice';
  assert.throws(readOfferWithoutChoice, InvalidChatRequest, missingChoice);
  assert.throws(choosePlanOnStop, InvalidChatRequest, 'Invalid personal plan choice');
  assert.throws(readInvalidOffer, z.ZodError);
  assert.throws(repeatConversationId, InvalidChatRequest, 'Conversation id belongs in the path');
}

it('uses a chosen plan only for a message and keeps its offer separate', checkPlanChoice);
it('rejects malformed plan choices and repeated conversation ids', checkInvalidChoices);

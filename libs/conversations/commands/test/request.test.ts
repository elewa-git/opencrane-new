/** @file Check which messages and personal plan choices a member can submit. */
import { assert, it } from 'vitest';
import { z } from 'zod';
import { chatInput, InvalidChatRequest, readChatCommand } from '../src/request.ts';

const request = { id: 'post_1', conversationId: 'chat_1', text: 'Hello' };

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

it('accepts an omitted list or one to 100 attachments on a post', checkAttachments);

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

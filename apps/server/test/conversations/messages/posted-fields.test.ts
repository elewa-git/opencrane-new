/** @file Keep attachment limits and the choice of requests for turn cleanup stable. */
import { assert, it } from 'vitest';
import { z } from 'zod';
import { postedInputs } from '@opencrane/conversations/closure-history';
import { chatInput } from '@opencrane/conversations/commands';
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

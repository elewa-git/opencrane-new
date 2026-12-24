/** @file Keep the choice of requests for turn cleanup stable. */
import { assert, it } from 'vitest';
import { z } from 'zod';
import { postedInputs } from '@opencrane/conversations/closure-history';
import { serverEvent } from '@opencrane/event-store';

const person = 'human';
const assistant = 'agent';
const service = 'system';
const posted = 'message.posted';
const closed = 'conversation.closed';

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

it('selects only human posts and keeps their order during cleanup', checkRequests);
it('refuses a damaged post with an invalid author during cleanup', checkInvalidAuthor);

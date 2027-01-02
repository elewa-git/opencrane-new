/** @file Exercise the saved context reader with an example from the registry. */

import { assert, it } from 'vitest';
import { z } from 'zod';

import { getEventDefinition } from '@opencrane/events/event-lookup';
import { memoryContextRecordedDataSchema, readRecordedContext } from '@opencrane/events-memory-context';

const eventName = 'agent.memory_context_recorded';
const example = getEventDefinition(eventName);
const data = memoryContextRecordedDataSchema.parse(example?.example);
const message = {
  type: eventName,
  data,
  id: 'prepared',
  subject: `conversation-${data.conversationId}`,
  source: 'opencrane-server',
  silo: 'test',
  time: '2026-10-15T12:00:00Z',
};

/** Return the validated event, including defaults that older records may omit. */
function checksSavedContext()
{
  const saved = readRecordedContext(JSON.stringify(message));
  assert.deepEqual(saved.data, data);
  assert.deepEqual(saved.correlation, {});
}

/** Reject a forged writer or a different conversation even with valid event data. */
function refusesWrongEnvelope()
{
  const otherWriter = { ...message, source: 'computer' };
  const otherChat = { ...message, subject: 'conversation-other' };
  for (const candidate of [otherWriter, otherChat]) {
    function read()
    {
      return readRecordedContext(JSON.stringify(candidate));
    }
    assert.throws(read, z.ZodError);
  }
}

/** A broken record cannot stand in for the absence of a withdrawal. */
function rejectsDamagedInput()
{
  function truncated()
  {
    return readRecordedContext('{');
  }
  function missingIdentity()
  {
    const incomplete = { ...message, data: { ...data, threadId: null } };
    return readRecordedContext(JSON.stringify(incomplete));
  }
  assert.throws(truncated, SyntaxError);
  assert.throws(missingIdentity, z.ZodError);
}

it('returns the checked event and its correlation fields', checksSavedContext);
it('requires the original writer and conversation', refusesWrongEnvelope);
it('rejects damaged JSON and missing identity fields', rejectsDamagedInput);

/** @file Check the registered retry and its link to the failure the requester saw. */

import { assert, it } from 'vitest';

import { childRetryRequestedEventSchema } from '@opencrane/events-conversations-children/request';
import { parseEventByType } from '@opencrane/events/parse';

const retryRequested = 'conversation.child_retry_requested';
const humanPrincipal = 'human';
const systemPrincipal = 'system';
const childRequested = 'conversation.child_requested';

const retry = { id: 'retry', commandId: 'retry',
  type: retryRequested, source: 'opencrane-server', silo: 'test',
  subject: 'conversation-parent', time: '2026-10-19T00:00:00Z',
  principal: { kind: humanPrincipal, id: 'alice' },
  data: { conversationId: 'parent', requestId: 'request', retryId: 'retry',
    failureEventId: 'failure', attempt: 2 } };

function acceptsRetry()
{
  assert.isTrue(parseEventByType(retry).success);
}
it('accepts a saved requester retry', acceptsRetry);

function refusesFields(patch: (typeof invalidFields)[number])
{
  const data = { ...retry.data, ...patch };
  const changed = { ...retry, data };
  assert.isFalse(parseEventByType(changed).success);
}
const invalidFields = [{ attempt: 1 }, { attempt: 4 }, { attempt: 1.5 }, { retryId: '' },
  { text: 'private canary' }];
const checkFields = it.each(invalidFields);
checkFields('refuses retry fields %j', refusesFields);

function refusesWriter(patch: (typeof invalidWriters)[number])
{
  const changed = { ...retry, ...patch };
  assert.isFalse(parseEventByType(changed).success);
}
const invalidWriters = [{ source: 'computer' }, { subject: 'conversation-other' },
  { principal: { kind: systemPrincipal, id: 'opencrane-server' } },
  { principal: { kind: systemPrincipal, id: 'computer' } }, { commandId: 'other' },
  { report: { computerId: 'pc', sequence: 1, digest: 'a'.repeat(64) } }];
const checkWriter = it.each(invalidWriters);
checkWriter('refuses retry writer %j', refusesWriter);

function rejectsDifferentEventType()
{
  assert.isTrue(childRetryRequestedEventSchema.safeParse(retry).success);
  const changed = { ...retry, type: childRequested };
  assert.isFalse(childRetryRequestedEventSchema.safeParse(changed).success);
}
it('rejects a different type through the direct retry schema', rejectsDifferentEventType);

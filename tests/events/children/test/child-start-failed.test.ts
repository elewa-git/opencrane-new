/** @file Check that the registry recognises a failure recorded by Server. */

import { assert, it } from 'vitest';

import { parseEventByType } from '@opencrane/events/parse';

const childStartFailed = 'conversation.child_start_failed';
const systemPrincipal = 'system';
const accessRefused = 'access_refused';
const unrecognisedFailure = 'outage';
const humanPrincipal = 'human';

const failure = { id: 'failure', commandId: 'failure',
  type: childStartFailed, source: 'opencrane-server', silo: 'test',
  subject: 'conversation-parent', time: '2026-10-19T00:00:00Z',
  principal: { kind: systemPrincipal, id: 'opencrane-server' },
  data: { conversationId: 'parent', requestId: 'request', childConversationId: 'child',
    intentEventId: 'intent', attempt: 1, stage: 'create', reason: accessRefused } };

function acceptsFailure()
{
  assert.isTrue(parseEventByType(failure).success);
}
it('accepts a saved server refusal', acceptsFailure);

function refusesFields(patch: (typeof invalidFields)[number])
{
  const data = { ...failure.data, ...patch };
  const changed = { ...failure, data };
  assert.isFalse(parseEventByType(changed).success);
}
const invalidFields = [{ attempt: 0 }, { attempt: 4 }, { attempt: 1.5 }, { stage: 'dispatch' },
  { reason: unrecognisedFailure }, { text: 'private canary' }];
const checkFields = it.each(invalidFields);
checkFields('refuses failure fields %j', refusesFields);

function refusesWriter(patch: (typeof invalidWriters)[number])
{
  const changed = { ...failure, ...patch };
  assert.isFalse(parseEventByType(changed).success);
}
const invalidWriters = [{ source: 'computer' }, { subject: 'conversation-other' },
  { principal: { kind: humanPrincipal, id: 'opencrane-server' } },
  { principal: { kind: systemPrincipal, id: 'computer' } }, { commandId: 'other' },
  { report: { computerId: 'pc', sequence: 1, digest: 'a'.repeat(64) } }];
const checkWriter = it.each(invalidWriters);
checkWriter('refuses failure writer %j', refusesWriter);

function acceptsActivationFailure()
{
  const data = { ...failure.data, stage: 'activation' };
  const changed = { ...failure, data };
  assert.isTrue(parseEventByType(changed).success);
}
it('accepts a proven activation refusal', acceptsActivationFailure);

/** @file Check that only a recorded requester can activate the intended child conversation. */

import { assert, it } from 'vitest';

import { childActivatedEventSchema } from '@opencrane/events-conversations-children/activation';
import { parseEventByType } from '@opencrane/events/parse';

const childActivated = 'conversation.child_activated';
const humanPrincipal = 'human';
const childRequested = 'conversation.child_requested';
const systemPrincipal = 'system';

const activation = { id: 'activation', commandId: 'activation',
  type: childActivated, source: 'opencrane-server', silo: 'test',
  subject: 'conversation-child', time: '2026-10-23T00:00:00Z',
  principal: { kind: humanPrincipal, id: 'alice' },
  data: { conversationId: 'child', parentConversationId: 'parent', requestId: 'request',
    intentEventId: 'intent', intentPosition: 3, creationEventId: 'creation', creationPosition: 4,
    firstInputId: 'input', firstInputPosition: 5, requestedBy: 'alice',
    assistantId: 'assistant', payingGroupId: 'payer', attempt: 1 } };

function acceptsActivation()
{
  assert.isTrue(parseEventByType(activation).success);
  assert.isTrue(childActivatedEventSchema.safeParse(activation).success);
  const changed = { ...activation, type: childRequested };
  assert.isFalse(childActivatedEventSchema.safeParse(changed).success);
}
it('accepts a checked child activation without allowing execution', acceptsActivation);

function refusesFields(patch: (typeof invalidFields)[number])
{
  const data = { ...activation.data, ...patch };
  const changed = { ...activation, data };
  assert.isFalse(parseEventByType(changed).success);
}
const invalidFields = [{ attempt: 0 }, { attempt: 4 }, { attempt: 1.5 }, { intentEventId: '' },
  { intentPosition: 0 }, { creationPosition: 3 }, { firstInputPosition: 4 },
  { parentConversationId: 'child' }, { requestedBy: 'bob' }, { text: 'private canary' }];
const checkFields = it.each(invalidFields);
checkFields('refuses invalid activation fields %j', refusesFields);

function refusesWriter(patch: (typeof invalidWriters)[number])
{
  const changed = { ...activation, ...patch };
  assert.isFalse(parseEventByType(changed).success);
}
const invalidWriters = [{ source: 'computer' }, { subject: 'conversation-parent' }, { commandId: 'other' },
  { principal: { kind: systemPrincipal, id: 'opencrane-server' } },
  { report: { computerId: 'pc', sequence: 1, digest: 'a'.repeat(64) } }];
const checkWriter = it.each(invalidWriters);
checkWriter('refuses an invalid activation writer %j', refusesWriter);

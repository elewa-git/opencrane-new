/** @file Check the parent request and joins that allow a child conversation to start. */

import { assert, it } from 'vitest';

import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';

const childRequested = 'conversation.child_requested';
const humanPrincipal = 'human';
const agentPrincipal = 'agent';

function record()
{
  const definition = getEventDefinition('conversation.child_requested');
  assert.isDefined(definition);
  return { id: 'intent', commandId: 'intent', type: childRequested,
    source: 'opencrane-server', silo: 'test', subject: 'conversation-parent',
    time: '2026-10-14T00:00:00Z', principal: { kind: humanPrincipal, id: 'alice' },
    data: { conversationId: 'parent', sourceMessageId: 'source', sourcePosition: 3,
      requestId: 'request', childConversationId: 'child', firstInputId: 'input',
      createdBy: 'alice', assistantId: 'assistant', payingGroupId: 'team',
      allowanceBoundCents: 1000, initialJoins: [{ participantId: 'alice',
        parentJoinEventId: 'join', parentJoinPosition: 1 }] } };
}

function acceptsRecord()
{
  const saved = record();
  assert.isTrue(parseEventByType(saved).success);
}
it('accepts the server intent without source text', acceptsRecord);

function refusesData(patch: (typeof invalidData)[number])
{
  const saved = record();
  saved.data = { ...saved.data, ...patch };
  assert.isFalse(parseEventByType(saved).success);
}
const noJoins: ReturnType<typeof record>['data']['initialJoins'] = [];
const invalidData = [{ allowanceBoundCents: 0 }, { allowanceBoundCents: 1001 },
  { allowanceBoundCents: 1.5 }, { initialJoins: noJoins }, { createdBy: 'bob' },
  { text: 'canary' }, { childConversationId: 'parent' }];
const checkData = it.each(invalidData);
checkData('refuses invalid data %j', refusesData);

function refusesEnvelope(patch: (typeof invalidEnvelopes)[number])
{
  const saved = record();
  const changed = { ...saved, ...patch };
  assert.isFalse(parseEventByType(changed).success);
}
const invalidEnvelopes = [{ source: 'computer' }, { subject: 'conversation-other' },
  { principal: { kind: humanPrincipal, id: 'bob' } }, { principal: { kind: agentPrincipal, id: 'alice' } },
  { commandId: undefined }, { report: { computerId: 'pc', sequence: 1, digest: 'a'.repeat(64) } }];
const checkEnvelope = it.each(invalidEnvelopes);
checkEnvelope('refuses a forged writer %j', refusesEnvelope);

function refusesJoins()
{
  const saved = record();
  const join = saved.data.initialJoins[0];
  assert.isDefined(join);
  const oversized = Array<typeof join>(98);
  for (const initialJoins of [[join, join], [{ ...join, parentJoinPosition: 3 }],
    [{ ...join, parentJoinPosition: 4 }], oversized.fill(join)])
  {
    refusesData({ initialJoins });
  }
}
it('refuses duplicate, oversized and late joins', refusesJoins);

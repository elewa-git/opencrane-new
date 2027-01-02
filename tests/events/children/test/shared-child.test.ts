/** @file Check that shared child joins are recorded separately from access to the parent. */

import { assert, it } from 'vitest';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { parseEventByType } from '@opencrane/events/parse';

const assistantSession = 'agent_session' as const;
const sharedChild = 'shared_child' as const;
const reviewedJoin = 'explicit_child' as const;
const groupChat = 'group' as const;
const malformed = 'private text';
const participantAdded = 'participant.added';

const origin = { parentConversationId: 'parent', sourceMessageId: 'source', sourcePosition: 3,
  intentEventId: 'intent', intentPosition: 4, requestId: 'request', firstInputId: 'input' };
const initialJoins = [
  { participantId: 'alice', parentJoinEventId: 'parent-created', parentJoinPosition: 1 },
  { participantId: 'bob', parentJoinEventId: 'bob-joined', parentJoinPosition: 2 },
];
const child = { conversationId: 'child', mode: assistantSession, contextKind: sharedChild,
  assistantId: 'assistant', payingGroupId: 'team', createdBy: 'alice', origin, initialJoins };

function parsesDistinctSessions()
{
  const legacy = { conversationId: 'private', assistantId: 'assistant', createdBy: 'alice' };
  const expected = { ...legacy, mode: assistantSession };
  assert.deepEqual(conversationCreatedDataSchema.parse(legacy), expected);
  assert.deepEqual(conversationCreatedDataSchema.parse(child), child);
}
it('keeps legacy private parsing and accepts recorded shared-child origins and parent joins',
  parsesDistinctSessions);

const invalidChildren = [
  { ...child, contextKind: malformed },
  { ...child, origin: { ...origin, sourceMessageId: 'private text' } },
  { ...child, mode: groupChat }, { ...child, participantIds: ['alice', 'bob'] },
  { ...child, payingGroupId: undefined }, { ...child, origin: { ...origin, sourcePosition: -1 } },
  { ...child, origin: { ...origin, parentConversationId: 'child' } },
  { ...child, origin: { ...origin, intentPosition: 3 } },
  { ...child, origin: { ...origin, firstInputId: '' } },
  { ...child, initialJoins: [initialJoins[1]] },
  { ...child, initialJoins: [initialJoins[0], initialJoins[0]] },
  { ...child, initialJoins: [{ ...initialJoins[0], parentJoinPosition: 5 }] },
];
function refusesChild(data: (typeof invalidChildren)[number])
{
  assert.strictEqual(conversationCreatedDataSchema.safeParse(data).success, false);
}
const checkChild = it.each(invalidChildren);
checkChild('refuses malformed origins and mixed child modes %#', refusesChild);

function refusesParentJoinAtSourcePosition()
{
  const equalPosition = {
    ...child,
    initialJoins: [{ ...initialJoins[0], parentJoinPosition: origin.sourcePosition }],
  };
  assert.strictEqual(conversationCreatedDataSchema.safeParse(equalPosition).success, false);
}
it('refuses a parent join at the source message position', refusesParentJoinAtSourcePosition);

function parsesExplicitJoin()
{
  const saved = { id: 'invite', subject: 'participation-child', type: participantAdded,
    source: 'server', silo: 'test', time: '2026-10-10T12:00:00Z' };
  const data = { conversationId: 'child', participantId: 'carol', addedBy: 'alice',
    contextKind: sharedChild, joinKind: reviewedJoin, reviewPosition: 8 };
  const joined = { ...saved, data };
  assert.strictEqual(parseEventByType(joined).success, true);
  const mixed = { ...data, parentJoinEventId: 'parent-created' };
  const invalid = { ...saved, data: mixed };
  assert.strictEqual(parseEventByType(invalid).success, false);
}
it('records an explicit child-only join without inherited parent rights', parsesExplicitJoin);

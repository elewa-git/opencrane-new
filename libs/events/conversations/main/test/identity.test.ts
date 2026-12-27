/** @file Check conversation subjects and the member who issued a preference command. */
import { assert, test } from 'vitest';

import {
  conversationEventId,
  conversationPreferenceStream,
  conversationPreferenceSubject,
  validPreferenceIdentity,
} from '../src/conversation.ts';

const participantAdded = 'participant.added';
const participantRemoved = 'participant.removed';
const conversationClosed = 'conversation.closed';
const posted = 'message.posted';
const human = 'human' as const;
const agent = 'agent' as const;
const saved = {
  id: 'event',
  type: posted,
  subject: 'conversation-room',
  silo: 'test',
  source: 'server',
  time: '2026-10-10T12:00:00Z',
  correlation: {},
  data: { conversationId: 'room' },
};

function checksConversationSubject()
{
  assert.equal(conversationEventId(saved), 'room');
  const subject = 'participation-room';
  for (const type of [participantAdded, participantRemoved, conversationClosed]) {
    const access = { ...saved, subject, type };
    assert.equal(conversationEventId(access), 'room');
    const earlier = { ...saved, type };
    assert.equal(conversationEventId(earlier), 'room');
  }
  const wrongStream = { ...saved, subject };
  const invalid = conversationEventId.bind(undefined, wrongStream);
  assert.throws(invalid, 'Conversation subject mismatch');
}

test('accepts participation subjects only on membership and close events', checksConversationSubject);

function rejectsMalformedIdentity()
{
  const malformed = [null, false, [], {}, { conversationId: 42 }, { conversationId: '' }];
  for (const payload of malformed) {
    const event = { ...saved, data: payload };
    const invalid = conversationEventId.bind(undefined, event);
    assert.throws(invalid, 'Invalid conversation identity');
  }
  const missingSilo = { ...saved, silo: '' };
  const read = conversationEventId.bind(undefined, missingSilo);
  assert.throws(read, 'Invalid conversation identity');
}

test('rejects a missing silo or conversation identity', rejectsMalformedIdentity);

function checksPreferenceOwner()
{
  const principal = { kind: human, id: 'alice' };
  const preference = {
    ...saved,
    commandId: 'command',
    subject: 'chat-state-alice',
    principal,
    data: { memberId: 'alice' },
  };
  assert.isTrue(validPreferenceIdentity(preference));
  const invalid = [
    { ...preference, data: null },
    { ...preference, data: { memberId: 12 } },
    { ...preference, subject: 'chat-state-other' },
    { ...preference, principal: { kind: agent, id: 'alice' } },
    { ...preference, principal: { ...principal, id: 'other' } },
    { ...preference, principal: undefined },
    { ...preference, commandId: undefined },
  ];
  type InvalidPreferenceData = (typeof invalid)[number]['data'];
  for (const record of invalid) {
    const valid = validPreferenceIdentity<InvalidPreferenceData>(record);
    assert.isFalse(valid);
  }
}

test('ties a preference to a command from its human owner', checksPreferenceOwner);

/** Match both the event catalogue stream and the original subject used for member choices. */
function checksPreferenceSubject()
{
  const savedStream = 'chat-state';
  const savedSubject = 'chat-state-alice';
  assert.equal(conversationPreferenceStream, savedStream);
  assert.equal(conversationPreferenceSubject('alice'), savedSubject);
}

test('keeps the saved stream and subject of a member preference', checksPreferenceSubject);

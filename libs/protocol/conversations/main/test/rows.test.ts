import { assert, it } from 'vitest';

import { chatConversationSchema, conversationRow } from '../src/rows.ts';

const conversationExample = 'conversation' as const;
const assistantSession = 'agent_session' as const;
const colleagueChat = 'direct' as const;
const groupChat = 'group' as const;
const personal = 'personal' as const;
const shared = 'team' as const;
const record = { conversationId: 'room', createdAt: '2026-01-01T12:00:00Z' };
const authored = { ...record, createdBy: 'alice' };
const assistant = { ...authored, assistantId: 'assistant' };
const direct = { ...authored, mode: colleagueChat, participantIds: ['alice', 'bea'] };
const group = { ...record, mode: groupChat, participantIds: ['alice', 'bea', 'carol'] };

function identifiesConversation()
{
  assert.equal(conversationRow, conversationExample);
  const row = { ...direct, kind: conversationExample } as const;
  assert.deepEqual(chatConversationSchema.parse(row), row);
}

it('marks a normal chat separately from the welcome entry', identifiesConversation);

function restoresLegacyMode()
{
  const expected = { ...assistant, mode: assistantSession };
  assert.deepEqual(chatConversationSchema.parse(assistant), expected);
  const kinds = [personal, shared] as const;
  for (const assistantKind of kinds) {
    const row = { ...expected, assistantKind };
    assert.deepEqual(chatConversationSchema.parse(row), row);
  }
}

it('fills in a missing assistant mode and keeps either kind of assistant', restoresLegacyMode);

function readsParticipants()
{
  assert.deepEqual(chatConversationSchema.parse(direct), direct);
  assert.deepEqual(chatConversationSchema.parse(group), group);
  const paired = { ...group, createdBy: 'alice', groupId: 'project', groupSnapshotPosition: 7 };
  assert.deepEqual(chatConversationSchema.parse(paired), paired);
}

it('reads direct chats and older groups without a recorded creator', readsParticipants);

function rejectsMixedRows()
{
  const unsupported = 'unrecognised';
  const invalid = [
    { ...record, assistantId: 'assistant' },
    { ...record, mode: colleagueChat, participantIds: direct.participantIds },
    { ...direct, participantIds: ['alice', 'alice'] },
    { ...direct, participantIds: ['bea', 'carol'] },
    { ...direct, assistantId: 'assistant' },
    { ...assistant, participantIds: direct.participantIds },
    { ...group, joinEventId: 'bad.id' },
    { ...group, groupSnapshotPosition: -1 },
    { ...group, status: unsupported },
  ];
  for (const row of invalid) {
    const parsed = chatConversationSchema.safeParse(row);
    assert.isFalse(parsed.success);
  }
}

it('rejects mismatched modes, missing creators and invalid group fields', rejectsMixedRows);

function readsSavedStates()
{
  const states = ['open', 'working', 'done', 'closed', 'failed', 'stopped', 'lost'] as const;
  for (const status of states) {
    const row = { ...group, status };
    assert.deepEqual(chatConversationSchema.parse(row), row);
  }
}

it('keeps the status of each saved conversation', readsSavedStates);

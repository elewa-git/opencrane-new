/** @file Check group membership limits and assistant ownership during replay. */

import { assert, it } from 'vitest';
import { assistantCreatedDataSchema, sessionAssistantSchema } from '@opencrane/events-agents';
import { groupConversationCommandSchema } from '@opencrane/events-conversations-membership/groups';

import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';

const groupChat = 'group' as const;
const assistantSession = 'agent_session' as const;
const group = {
  conversationId: 'chat',
  createdBy: 'alice',
  mode: groupChat,
  participantIds: ['alice', 'bob'],
};

function acceptsGroup()
{
  assert.deepEqual(conversationCreatedDataSchema.parse(group), group);
  const associated = { ...group, groupId: 'team', groupSnapshotPosition: 12 };
  assert.deepEqual(conversationCreatedDataSchema.parse(associated), associated);
}

it('accepts an explicit group audience and a paired group snapshot', acceptsGroup);

const invalidGroups = [
  { ...group, assistantId: 'assistant' }, { ...group, payingGroupId: 'team' },
  { ...group, participantIds: ['alice', 'alice'] },
  { ...group, participantIds: ['bob', 'carol'] }, { ...group, participantIds: ['alice'] },
  { ...group, groupId: 'team' }, { ...group, groupSnapshotPosition: 12 },
  { ...group, groupId: 'team', groupSnapshotPosition: -1 },
  { ...group, groupId: 'team', groupSnapshotPosition: 1.5 },
  { ...group, conversationId: 'provider-reserved' },
  { ...group, participantIds: ['alice', 'bad.id'] },
  { ...group, createdBy: 'a'.repeat(201) },
  { ...group, mode: assistantSession, assistantId: 'assistant' },
];

function rejectsGroup(data: (typeof invalidGroups)[number])
{
  const result = conversationCreatedDataSchema.safeParse(data);
  assert.isFalse(result.success);
}

it.each(invalidGroups)('refuses invalid or mixed group data %#', rejectsGroup);

function groupOf(size: number)
{
  const participantIds: string[] = [];
  for (let index = 0; index < size - 1; index++) {
    participantIds.push(`member_${index}`);
  }
  participantIds.push('alice');
  return { ...group, participantIds };
}

function boundsAudience()
{
  const historical = groupOf(100);
  const oversized = groupOf(101);
  const accepted = conversationCreatedDataSchema.safeParse(historical);
  const rejected = conversationCreatedDataSchema.safeParse(oversized);
  assert.isTrue(accepted.success);
  assert.isFalse(rejected.success);
}

it('keeps existing groups with up to 100 members readable', boundsAudience);

function reservesAccessEntries()
{
  const largest = groupOf(97);
  const earlier = groupOf(98);
  const accepted = groupConversationCommandSchema.safeParse(largest);
  const refused = groupConversationCommandSchema.safeParse(earlier);
  const replayed = conversationCreatedDataSchema.safeParse(earlier);
  assert.isTrue(accepted.success);
  assert.isFalse(refused.success);
  assert.isTrue(replayed.success);
}

it('leaves three access entries free on a new group command', reservesAccessEntries);

function keepsSessionAssistantKeys()
{
  const kinds = sessionAssistantSchema.shape.kind.enum;
  assert.equal(kinds.personal, 'personal');
  assert.equal(kinds.team, 'team');
}

it('keeps the saved assistant keys available to session readers', keepsSessionAssistantKeys);

/** Read only session identity fields from an older record without changing the rules for writes. */
function readsEarlierAssistant()
{
  const team = 'team';
  const stored = { assistantId: 'legacy', kind: team, ownerId: '', payingGroupId: '' } as const;
  const earlier = { ...stored, grants: [], name: 'Existing helper' };
  const session = sessionAssistantSchema.parse(earlier);
  const fields = { kind: team, ownerId: '', payingGroupId: '' } as const;
  assert.deepEqual(session, fields);
  const write = assistantCreatedDataSchema.safeParse(stored);
  assert.isFalse(write.success);
}

/** Preserve the optional payer and refuse an absent owner, a non-text payer or an unknown kind. */
function checksAssistantIdentity()
{
  const personal = 'personal';
  const unsupported = 'other';
  const identity = { kind: personal, ownerId: 'alice' } as const;
  const session = sessionAssistantSchema.parse(identity);
  assert.deepEqual(session, identity);
  const missing = { kind: personal };
  const wrongPayer = { ...identity, payingGroupId: 42 };
  const wrongKind = { ...identity, kind: unsupported };
  for (const record of [missing, wrongPayer, wrongKind])
  {
    const checked = sessionAssistantSchema.safeParse(record);
    assert.isFalse(checked.success);
  }
}

it('keeps earlier session reads separate from new assistant creation', readsEarlierAssistant);
it('checks the owner, optional payer and assistant kind', checksAssistantIdentity);

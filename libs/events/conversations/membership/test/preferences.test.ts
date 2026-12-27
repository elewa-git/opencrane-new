/** @file Pin the saved archive and read choices that apply to one membership. */
import { assert, it } from 'vitest';

import {
  conversationArchiveSetDataSchema,
  conversationReadAdvancedDataSchema,
} from '@opencrane/events-conversations/preferences';

const participant = { conversationId: 'chat_1', memberId: 'member_1' };
const membership = { ...participant, joinEventId: 'join_1' };
const choice = { archived: true };
const receipt = { throughPosition: 1, throughEventId: 'message_1' };

/** A member may archive the conversation or put it back in the active list. */
function checksArchiveChoice()
{
  const archived = { ...membership, ...choice };
  const active = { ...membership, archived: false };
  const text = { ...membership, archived: 'false' };
  const extra = { ...archived, ...receipt };
  assert.deepEqual(conversationArchiveSetDataSchema.parse(archived), archived);
  assert.deepEqual(conversationArchiveSetDataSchema.parse(active), active);
  assert.isFalse(conversationArchiveSetDataSchema.safeParse(text).success);
  assert.isFalse(conversationArchiveSetDataSchema.safeParse(extra).success);
}

it('requires a boolean archive choice and rejects read fields', checksArchiveChoice);

/** Tie the last read position to its named event. */
function checksReadReceipt()
{
  const read = { ...membership, ...receipt };
  const missing = { ...read, throughEventId: '' };
  const extra = { ...read, ...choice };
  assert.deepEqual(conversationReadAdvancedDataSchema.parse(read), read);
  assert.isFalse(conversationReadAdvancedDataSchema.safeParse(missing).success);
  assert.isFalse(conversationReadAdvancedDataSchema.safeParse(extra).success);
  const invalid = [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1];
  for (const throughPosition of invalid) {
    const damaged = { ...read, throughPosition };
    assert.isFalse(conversationReadAdvancedDataSchema.safeParse(damaged).success);
  }
}

it('requires a positive whole read position and its event ID', checksReadReceipt);

/** A member who leaves and returns gets a separate set of preferences. */
function requiresMembership()
{
  const absent = { ...participant, joinEventId: '' };
  const invalidMember = { ...membership, memberId: 'member.one' };
  const invalidChat = { ...membership, conversationId: 'provider-private' };
  for (const fields of [participant, absent, invalidMember, invalidChat]) {
    const archive = { ...fields, ...choice };
    const read = { ...fields, ...receipt };
    assert.isFalse(conversationArchiveSetDataSchema.safeParse(archive).success);
    assert.isFalse(conversationReadAdvancedDataSchema.safeParse(read).success);
  }
}

it('requires a member, a chat and a join event for both choices', requiresMembership);

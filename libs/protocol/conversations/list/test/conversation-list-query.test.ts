/** @file Check list requests and the changes a member can submit for the current join. */
import { assert, it } from 'vitest';

import { chatStateCommandSchema } from '@opencrane/protocol-conversations-list/preferences';
import { conversationListQuery, matchesSection } from '@opencrane/protocol-conversations-list/query';

/** Keep the section, page size and search defaults for links without query fields. */
function defaultPage()
{
  const page = conversationListQuery.parse({});
  const expected = { section: 'recent', q: '', limit: 20 };
  assert.deepEqual(page, expected);
}

/** Read a page size from a URL and leave the continuation unchanged. */
function archivedPage()
{
  const q = 'x'.repeat(100);
  const cursor = 'y'.repeat(2000);
  const input = { section: 'archived', q, cursor, limit: '50' } as const;
  const page = conversationListQuery.parse(input);
  const expected = { ...input, limit: 50 };
  assert.deepEqual(page, expected);
}

/** Reject unrecognised fields and out-of-range values before reading conversations. */
function invalidPages()
{
  const cases = [
    { section: 'all' },
    { q: 'x'.repeat(101) },
    { cursor: 'y'.repeat(2001) },
    { limit: '51' },
    { limit: '0' },
    { limit: '1.5' },
    { memberId: 'someone-else' },
  ];
  for (const input of cases)
  {
    const parsed = conversationListQuery.safeParse(input);
    assert.isFalse(parsed.success);
  }
}

it('starts on the first page of recent conversations', defaultPage);
it('checks a saved search for archived conversations', archivedPage);
it('refuses unsupported list filters and limits', invalidPages);

/** Use the member's archive choice for both a chat and the welcome conversation. */
function matchingSection()
{
  assert.isTrue(matchesSection('recent', false));
  assert.isTrue(matchesSection('archived', true));
  assert.isFalse(matchesSection('recent', true));
  assert.isFalse(matchesSection('archived', false));
}

it('keeps archived and recent conversations in separate lists', matchingSection);

const archiveChoice = 'archive';
const readChoice = 'read';

const archiveCommand = {
  id: 'archive-one',
  action: archiveChoice,
  joinEventId: 'join-first',
  archived: true,
  expectedArchivePosition: 0,
} as const;

const readCommand = {
  id: 'read-one',
  action: readChoice,
  joinEventId: 'join-first',
  throughPosition: 1,
  throughEventId: 'message-one',
} as const;

/** Accept the first archive choice and a read that points to an actual event position. */
function initialChoices()
{
  const archive = chatStateCommandSchema.parse(archiveCommand);
  const read = chatStateCommandSchema.parse(readCommand);
  assert.deepEqual(archive, archiveCommand);
  assert.deepEqual(read, readCommand);
}

/** Reject incomplete commands, mixed actions and untrusted fields before reading a chat. */
function invalidChoices()
{
  const cases = [
    { ...archiveCommand, expectedArchivePosition: -1 },
    { ...archiveCommand, archived: 'true' },
    { ...archiveCommand, joinEventId: undefined },
    { ...archiveCommand, id: 'extra.subject' },
    { ...archiveCommand, action: readChoice },
    { ...readCommand, throughPosition: 0 },
    { ...readCommand, throughPosition: 1.1 },
    { ...readCommand, throughEventId: '' },
    { ...readCommand, joinEventId: '' },
    { ...readCommand, memberId: 'other' },
  ];
  for (const input of cases)
  {
    const result = chatStateCommandSchema.safeParse(input);
    assert.isFalse(result.success);
  }
}

it('accepts archive and read commands for one join', initialChoices);
it('refuses invalid positions, IDs and unexpected fields', invalidChoices);

/** @file Protect saved search links and the limits Server applies before loading a page. */
import { assert, it } from 'vitest';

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

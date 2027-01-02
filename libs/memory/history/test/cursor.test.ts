/** @file Keep later Memory pages on the original query, offset and expiry time. */

import assert from 'node:assert/strict';
import { it } from 'vitest';

import { MemoryConflict } from '../src/memory-conflict.logic.ts';
import { pageCursor, readCursor } from '../src/page-cursor.logic.ts';

const secret = 'memory reader fixture';
const search = 'current search';
const asOf = new Date('2030-02-01T12:30:00.000Z');

/** A later page must use the original time when excluding expired facts. */
function resumesSearch()
{
  const cursor = pageCursor(secret, search, 20, asOf);
  const page = readCursor(secret, search, cursor);
  assert.deepEqual(page, { offset: 20, asOf });
}

/** Even a signed page can have an offset the reader cannot use. */
function rejectsOffset(offset: number)
{
  const cursor = pageCursor(secret, search, offset, asOf);

  /** Reopen a page that was issued with an invalid offset. */
  function resume()
  {
    return readCursor(secret, search, cursor);
  }

  assert.throws(resume, MemoryConflict);
}

/** The signature for one query cannot authorise resuming another query. */
function rejectsOtherSearch()
{
  const cursor = pageCursor(secret, search, 20, asOf);

  /** Reuse the same signed offset with a different query. */
  function resume()
  {
    return readCursor(secret, 'different search', cursor);
  }

  assert.throws(resume, MemoryConflict);
}

it('resumes at the saved offset and time', resumesSearch);
it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1])('rejects a signed offset of %s', rejectsOffset);
it('rejects a valid page from another search', rejectsOtherSearch);

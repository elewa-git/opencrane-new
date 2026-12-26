import { expect, it } from 'vitest';
import { MemoryConflict, pageCursor, readCursor } from '../src/reads.ts';

const secret = 'memory reader fixture';
const search = 'current search';
const asOf = new Date('2030-02-01T12:30:00.000Z');

/** A later page must use the original time when excluding expired facts. */
function resumesSearch()
{
  const cursor = pageCursor(secret, search, 20, asOf);
  const page = readCursor(secret, search, cursor);
  expect(page).toEqual({ offset: 20, asOf });
}

/** Even a signed page can have an offset the reader cannot use. */
function rejectsOffset(offset: number)
{
  const cursor = pageCursor(secret, search, offset, asOf);

  function resume()
  {
    return readCursor(secret, search, cursor);
  }

  expect(resume).toThrow(MemoryConflict);
}

/** The signature for one query cannot authorise resuming another query. */
function rejectsOtherSearch()
{
  const cursor = pageCursor(secret, search, 20, asOf);

  function resume()
  {
    return readCursor(secret, 'different search', cursor);
  }

  expect(resume).toThrow(MemoryConflict);
}

it('resumes at the saved offset and time', resumesSearch);
it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1])('rejects a signed offset of %s', rejectsOffset);
it('rejects a valid page from another search', rejectsOtherSearch);

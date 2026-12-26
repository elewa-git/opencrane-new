/** @file Check the characters PostgreSQL can store in the JSONB values used for event data. */
import { assert, it } from 'vitest';

import { storageSafeTextSchema } from '../src/storage-safe-text.ts';

const readable = ['', '  Keep the spacing.\n', 'A bird \ud83d\udc26 in flight'];
const invalid = ['before\u0000after', 'before\ud800after', 'before\udfffafter', '\udfff\ud800'];

/** Preserve valid text, including a character represented by a pair of UTF-16 code units. */
function keepText(text: string)
{
  const parsed = storageSafeTextSchema.parse(text);
  assert.equal(parsed, text);
}

/** Reject a bad character anywhere in the string, even between readable words. */
function rejectText(text: string)
{
  const result = storageSafeTextSchema.safeParse(text);
  assert.isFalse(result.success);
}

it.each(readable)('preserves readable text %j', keepText);
it.each(invalid)('rejects text JSONB cannot store %j', rejectText);

import { assert, it } from 'vitest';
import { query } from '../src/registry-query.ts';

function acceptsOneName()
{
  const exact = 'a'.repeat(80);
  assert.deepEqual(query.parse({ search: '  ab ' }), { search: 'ab' });
  assert.deepEqual(query.parse({ search: exact }), { search: exact });
}

function rejectsAmbiguousNames()
{
  const invalid = [
    {}, { search: ' a ' }, { search: 'a'.repeat(81) },
    { search: ['clock', 'tools'] }, { search: 'clock', limit: '1' },
    { search: '\nclock' }, { search: 'clo\u200bck' },
  ];
  for (const input of invalid) {
    const parsed = query.safeParse(input);
    assert.equal(parsed.success, false);
  }
}

it('accepts one trimmed name between two and eighty characters', acceptsOneName);
it('rejects extra terms, hidden characters and out of range names', rejectsAmbiguousNames);

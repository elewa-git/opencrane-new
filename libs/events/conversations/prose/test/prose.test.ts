import { assert, it } from 'vitest';
import { readConversationProse } from '../src/prose.ts';

/** Leave the text unchanged and never return an adjacent private field. */
function readsOnlyTheUtterance()
{
  const utterance = '  First line\nNext line 🦢  ';
  const message = { utterance, recipient: 'member_1' };
  const text = readConversationProse(message);
  assert.equal(text, utterance);

  const blank = { utterance: '' };
  const emptyText = readConversationProse(blank);
  assert.equal(emptyText, '');
}

/** Count a supplementary character as one Unicode code point at the limit. */
function checksLength()
{
  const utterance = '🦢'.repeat(1_048_576);
  const message = { utterance };
  const text = readConversationProse(message);
  assert.equal(text, utterance);
  const oversized = { utterance: utterance + 'a' };
  assertRefused(oversized);
}

/** Reject missing text and characters that cannot be stored. */
function checksInvalidRecords()
{
  const missing = {};
  assertRefused(missing);
  for (const utterance of [false, 7, null, 'a\u0000b', '\ud800', '\udfff']) {
    const message = { utterance };
    assertRefused(message);
  }
}

/** Observe a parser failure without accepting a shortened or repaired message. */
function assertRefused(message: Record<string, string | boolean | number | null>)
{
  function readMessage()
  {
    readConversationProse(message);
  }
  assert.throws(readMessage);
}

it('returns only the original message text', readsOnlyTheUtterance);
it('checks the saved size before returning text', checksLength);
it('rejects missing, invalid or unsafe text', checksInvalidRecords);

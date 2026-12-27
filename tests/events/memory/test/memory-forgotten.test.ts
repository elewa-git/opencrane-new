/** @file Check that a request to forget has the right revision and contains no private payload. */

import { assert, it } from 'vitest';

import { parseEventByType } from '@opencrane/events/parse';

const memoryForgotten = 'memory.forgotten';
const memberPrincipal = 'human';
const personalMemory = 'person';
const scopeId = 'a'.repeat(64);
const forgotten = {
  id: 'forget-root',
  commandId: 'forget-root',
  type: memoryForgotten,
  source: 'opencrane-server',
  subject: `scope-${scopeId}`,
  silo: 'acme',
  time: '2026-10-11T00:00:00Z',
  principal: { kind: memberPrincipal, id: 'alice' },
  correlation: {},
  data: {
    schemaVersion: 1,
    scopeId,
    scopeKind: personalMemory,
    ownerId: 'alice',
    memoryId: 'root',
    expectedRevision: 1,
    revision: 2,
  },
};

function accepted()
{
  assert.isTrue(parseEventByType(forgotten).success);
}
it('accepts a payload-free tombstone with an exact next revision', accepted);

const invalidData = [
  { ...forgotten.data, revision: 1 },
  { ...forgotten.data, expectedRevision: Number.MAX_SAFE_INTEGER, revision: Number.MAX_SAFE_INTEGER },
  { ...forgotten.data, text: 'Private text' },
  { ...forgotten.data, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' },
];

function refused(data: typeof invalidData[number])
{
  const input = { ...forgotten, data };
  assert.isFalse(parseEventByType(input).success);
}
it.each(invalidData)('refuses an invalid tombstone %j', refused);

function wrongStream()
{
  const input = { ...forgotten, subject: 'scope-other' };
  assert.isFalse(parseEventByType(input).success);
}
it('refuses a tombstone on another scope stream', wrongStream);

function legacy()
{
  const data = { scopeId: 'old-scope', memoryId: 'old-fact' };
  const input = { ...forgotten, data, subject: 'scope-old-scope' };
  assert.isTrue(parseEventByType(input).success);
}
it('preserves the exact legacy shape for replay without inventing a revision', legacy);

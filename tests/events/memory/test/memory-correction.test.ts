/** @file Check both current and legacy corrections against their original fact. */

import { assert, it } from 'vitest';

import { memoryWrittenExample } from '@opencrane/events-memory-records';
import { parseEventByType } from '@opencrane/events/parse';

const corrected = 'memory.corrected';
const memberPrincipal = 'human';
const humanCorrection = 'human';
const groupMemory = 'group';
const preference = 'preference';
const freeText = 'free text';
const correction = {
  id: 'correction',
  commandId: 'correction',
  type: corrected,
  source: 'opencrane-server',
  subject: `scope-${memoryWrittenExample.scopeId}`,
  silo: 'test',
  time: '2026-10-17T00:00:00Z',
  principal: { kind: memberPrincipal, id: 'alice' },
  correlation: {},
  data: {
    ...memoryWrittenExample,
    expectedRevision: 3,
    revision: 4,
    supersedes: { memoryId: memoryWrittenExample.memoryId, revision: 3 },
    reason: humanCorrection,
  },
};

function acceptsCurrentAndLegacyCorrections()
{
  const data = {
    scopeId: 'old-scope',
    memoryId: 'old-fact',
    ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0',
    keyId: 'key:old',
  };
  const legacy = { ...correction, data };
  assert.isTrue(parseEventByType(correction).success);
  assert.isTrue(parseEventByType(legacy).success);
}
it('accepts a complete correction and retains the explicit legacy parser',
  acceptsCurrentAndLegacyCorrections);

const correctionReasons = [humanCorrection, 'merge', 'contradiction', 'expiry'];

function acceptsReason(reason: string)
{
  const data = { ...correction.data, reason };
  const event = { ...correction, data };
  const parsed = parseEventByType(event);
  assert.isTrue(parsed.success);
}
it.each(correctionReasons)('accepts an existing correction reason %s', acceptsReason);

const invalid = [
  { keyId: 'key:old' }, { ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0' },
  { expectedRevision: 2 }, { revision: Number.MAX_SAFE_INTEGER + 1 },
  { supersedes: { memoryId: 'other', revision: 3 } },
  { supersedes: { memoryId: memoryWrittenExample.memoryId, revision: 2 } },
  { scopeKind: groupMemory, kind: preference }, { text: 'private replacement' },
  { reason: freeText }, { expiresAt: '2026-01-01T00:00:00Z' },
  { dependsOn: [{ scopeId: memoryWrittenExample.scopeId,
    memoryId: memoryWrittenExample.memoryId, revision: 3 }] },
];

function refused(patch: typeof invalid[number])
{
  const input = { ...correction, data: { ...correction.data, ...patch } };
  assert.isFalse(parseEventByType(input).success);
}
it.each(invalid)('refuses invalid correction metadata %j', refused);

function wrongSubject()
{
  const other = { ...correction, subject: 'scope-other' };
  assert.isFalse(parseEventByType(other).success);
}
it('binds the replacement to its scope subject', wrongSubject);

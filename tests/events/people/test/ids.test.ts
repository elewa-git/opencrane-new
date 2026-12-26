/** @file Keep shared identifiers compatible with earlier grants and model references. */

import { assert, it } from 'vitest';

import { legacyIdentifierTextSchema } from '@opencrane/events-grants/legacy-identifier';
import { providerKeySchema } from '@opencrane/events-models-providers';
import { recordIdPattern, recordIdSchema } from '@opencrane/events-fields/ids';
import { assistantGrantSchema } from '@opencrane/events-agents/grants';

const modelResource = 'model';
const toolServer = 'mcp_server';

const oldPatterns = [/^[\w-]{1,200}$/u, /^[A-Za-z0-9_-]{1,200}$/u];
const cases = [
  { value: '', accepted: false },
  { value: 'a', accepted: true },
  { value: 'a'.repeat(200), accepted: true },
  { value: 'a'.repeat(201), accepted: false },
  { value: 'AZaz09_-', accepted: true },
  { value: '.', accepted: false },
  { value: 'a b', accepted: false },
  { value: 'a/b', accepted: false },
  { value: 'a:b', accepted: false },
  { value: 'a\n', accepted: false },
  { value: 'é', accepted: false },
  { value: 'K', accepted: false },
  { value: '中', accepted: false },
  { value: '😀', accepted: false },
  { value: 'e\u0301', accepted: false },
];

function preservesOldIdPatterns()
{
  for (const { value, accepted } of cases)
  {
    for (const oldPattern of oldPatterns)
    {
      const legacy = oldPattern.test(value);
      assert.strictEqual(legacy, accepted, value);
      assert.strictEqual(recordIdPattern.test(value), legacy, value);
      assert.strictEqual(recordIdSchema.safeParse(value).success, legacy, value);
    }
  }
}

function sharesProviderIdSchema()
{
  assert.strictEqual(providerKeySchema.shape.providerId, recordIdSchema);
}

function distinguishesModelGrantIds()
{
  const model = { resourceType: modelResource, resourceId: 'model.v1' };
  const server = { resourceType: toolServer, resourceId: 'server-1' };
  const invalid = { resourceType: toolServer, resourceId: 'server.v1' };
  assert.isTrue(assistantGrantSchema.safeParse(model).success);
  assert.isTrue(assistantGrantSchema.safeParse(server).success);
  assert.isFalse(assistantGrantSchema.safeParse(invalid).success);
}

it('preserves both old ID patterns at length and character boundaries', preservesOldIdPatterns);
it('checks provider IDs with the shared record ID schema', sharesProviderIdSchema);
it('keeps model grant IDs distinct from record IDs', distinguishesModelGrantIds);

/** Preserve old receipt lookups without making today's record ids more permissive. */
function distinguishesSavedReferences()
{
  const examples = [
    { saved: 17, text: '17' },
    { saved: false, text: 'false' },
    { saved: null, text: 'null' },
    { saved: undefined, text: 'undefined' },
    { saved: ['team', 17], text: 'team,17' },
    { saved: {}, text: '[object Object]' },
    { saved: '', text: '' },
    { saved: 'model.v1', text: 'model.v1' },
  ];
  for (const example of examples)
  {
    assert.strictEqual(legacyIdentifierTextSchema.parse(example.saved), example.text);
    assert.isFalse(recordIdSchema.safeParse(example.saved).success);
  }
  assert.strictEqual(legacyIdentifierTextSchema.parse('team-17'), 'team-17');
}

it('preserves earlier identifier conversions only for the original readers',
  distinguishesSavedReferences);

import { expect, it } from 'vitest';
import { legacyIdentifierTextSchema } from '@opencrane/events-grants/legacy-identifier';
import { providerKeySchema } from '@opencrane/events-models-providers';
import { recordIdPattern, recordIdSchema } from '@opencrane/events-fields/ids';
import { assistantGrantSchema } from '@opencrane/events-agents/grants';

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

function preservesOldIdPatterns() {
  for (const { value, accepted } of cases) {
    for (const oldPattern of oldPatterns) {
      expect(oldPattern.test(value), value).toBe(accepted);
      expect(recordIdPattern.test(value), value).toBe(oldPattern.test(value));
      expect(recordIdSchema.safeParse(value).success, value).toBe(oldPattern.test(value));
    }
  }
}

function sharesProviderIdSchema() {
  const providerId = expect(providerKeySchema.shape.providerId);
  providerId.toBe(recordIdSchema);
}

function distinguishesModelGrantIds() {
  expect(assistantGrantSchema.safeParse({ resourceType: 'model', resourceId: 'model.v1' })
    .success).toBe(true);
  expect(assistantGrantSchema.safeParse({ resourceType: 'mcp_server', resourceId: 'server-1' })
    .success).toBe(true);
  expect(assistantGrantSchema.safeParse({ resourceType: 'mcp_server', resourceId: 'server.v1' })
    .success).toBe(false);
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
    expect(legacyIdentifierTextSchema.parse(example.saved)).toBe(example.text);
    expect(recordIdSchema.safeParse(example.saved).success).toBe(false);
  }
  expect(legacyIdentifierTextSchema.parse('team-17')).toBe('team-17');
}

it('preserves earlier identifier conversions only for the original readers',
  distinguishesSavedReferences);

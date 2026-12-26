import { assert, it } from 'vitest';

import { toolReviewDefinitionSchema } from '../src/tool-definition.ts';

/** A field can have no restrictions, reject every value or describe a set of choices. */
function readSavedSchema()
{
  const properties = {
    optional: true,
    disabled: false,
    category: { enum: ['business', 'personal'] },
  };
  const saved = {
    name: 'list',
    inputSchema: { properties, required: ['category'] },
    outputSchema: { additionalProperties: false },
    annotations: { readOnlyHint: true },
    metadata: null,
    _meta: { source: 'review' },
    extension: { values: [false, null] },
  };
  const checked = toolReviewDefinitionSchema.parse(saved);
  assert.deepEqual(checked, saved);
  const noFields = { name: 'list', inputSchema: {} };
  assert.deepEqual(toolReviewDefinitionSchema.parse(noFields), noFields);
}

/** A malformed field must prevent a comparison even when other fields are valid. */
function rejectInvalidDefinition()
{
  const invalid = [null, 'required', 12, ['a', 'b']];
  for (const malformed of invalid)
  {
    const properties = { enabled: true, category: malformed };
    const inputSchema = { properties };
    const result = toolReviewDefinitionSchema.safeParse({ name: 'list', inputSchema });
    assert.isFalse(result.success);
  }
  const missing = [{ name: 'list' }, { inputSchema: {} }];
  for (const definition of missing)
    assert.isFalse(toolReviewDefinitionSchema.safeParse(definition).success);
}

it('retains boolean and object fields, missing properties and extra JSON', readSavedSchema);
it('rejects malformed fields and incomplete saved tools', rejectInvalidDefinition);

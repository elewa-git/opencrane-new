/** @file Test the registered data example and an unexpected extra field for each event. */
import { assert, describe, it } from 'vitest';
import { eventRegistry } from '@opencrane/events/registry';

function allExamples()
{
  for (const entry of eventRegistry) {
    function acceptsExample()
    {
      const result = entry.dataSchema.safeParse(entry.example);
      assert.isTrue(result.success);
    }

    function refusesExtraField()
    {
      const data = { ...entry.example, unexpectedField: 'nope' };
      const result = entry.dataSchema.safeParse(data);
      assert.isFalse(result.success);
    }

    function checkDefinition()
    {
      it('accepts its own valid example', acceptsExample);
      it('rejects that example with one extra field added', refusesExtraField);
    }
    describe(entry.type, checkDefinition);
  }
}
describe('every event data schema, generated from the registry', allExamples);

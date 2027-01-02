/** @file Check the model choice names read by the Web model table. */
import { assert, it } from 'vitest';

import { modelBindingSchema } from '@opencrane/protocol-models-usage';

/** Keep the model table's assistant and silo choices compatible with saved bindings. */
function usageChoices()
{
  const targets = { assistant: 'assistant', silo_default: 'silo_default' };
  const states = { active: 'active', paused: 'paused' };
  assert.deepEqual(modelBindingSchema.shape.kind.enum, targets);
  assert.deepEqual(modelBindingSchema.shape.state.enum, states);
}

it('keeps the names of model binding targets and states', usageChoices);

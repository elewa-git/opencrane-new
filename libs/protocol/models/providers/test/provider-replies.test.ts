/** @file Check provider settings replies, saved choices and refusal reasons. */
import { assert, it } from 'vitest';

import { modelBindingSchema } from '@opencrane/protocol-models-providers/model-usage';
import {
  providerChoiceRefusalSchema, providerForbiddenSchema,
} from '@opencrane/protocol-models-providers/refusals';
import {
  providerChangeReceiptSchema, providerRowSchema,
} from '@opencrane/protocol-models-providers/registry';

const choices = ['permission_denied', 'connection_not_ready', 'model_not_enabled'];
const noPrice = 'unknown_price';

/** Confirm that only the paid test can fail because the model has no price. */
function refusalReasons()
{
  const refused = 'refused';
  for (const reason of choices)
  {
    const refusal = { status: refused, reason };
    const reply = providerForbiddenSchema.parse(refusal);
    const choice = providerChoiceRefusalSchema.parse(reason);
    assert.deepEqual(reply, { reason });
    assert.equal(choice, reason);
  }
  const missingPrice = { reason: noPrice };
  const reply = providerForbiddenSchema.parse(missingPrice);
  const choice = providerChoiceRefusalSchema.safeParse(noPrice);
  assert.deepEqual(reply, missingPrice);
  assert.isFalse(choice.success);
}

/** Leave the reason unspecified for an unfamiliar or malformed refusal. */
function unrelatedReasons()
{
  const unfamiliar = 'unrecognised';
  const refusals = [null, {}, { reason: 0 }, { reason: unfamiliar }, noPrice];
  for (const reply of refusals)
  {
    const checked = providerForbiddenSchema.safeParse(reply);
    assert.isFalse(checked.success);
  }
}

/** Pin the provider services and choice refusals that Web recognises. */
function providerChoices()
{
  const services = ['openai', 'anthropic'];
  assert.deepEqual(providerRowSchema.shape.provider.options, services);
  assert.deepEqual(providerChoiceRefusalSchema.options, choices);
}

/** Keep the model table's assistant and silo choices compatible with saved bindings. */
function usageChoices()
{
  const targets = { assistant: 'assistant', silo_default: 'silo_default' };
  const states = { active: 'active', paused: 'paused' };
  assert.deepEqual(modelBindingSchema.shape.kind.enum, targets);
  assert.deepEqual(modelBindingSchema.shape.state.enum, states);
}

/** Preserve optional progress text, but never report an unsuccessful write as a saved change. */
function providerReceipt()
{
  const appended = 'appended';
  const failed = 'unavailable';
  const projection = { content: 'waiting', iam: 'current' };
  const receipt = { status: appended, revision: 1, projection } as const;
  const refused = { ...receipt, status: failed };
  const fractional = { ...receipt, revision: 1.5 };
  const minimal = { status: appended } as const;
  const saved = providerChangeReceiptSchema.parse(receipt);
  const simple = providerChangeReceiptSchema.parse(minimal);
  const notSaved = providerChangeReceiptSchema.safeParse(refused);
  const invalid = providerChangeReceiptSchema.safeParse(fractional);
  assert.deepEqual(saved, receipt);
  assert.deepEqual(simple, minimal);
  assert.isFalse(notSaved.success);
  assert.isFalse(invalid.success);
}

it('recognises a missing price without adding it to the binding reasons', refusalReasons);
it('never infers a specific cause from another refusal', unrelatedReasons);
it('keeps the names of provider services and choice refusals', providerChoices);
it('keeps the names of model binding targets and states', usageChoices);
it('requires a recorded change and checks the optional progress', providerReceipt);

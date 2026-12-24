/** @file Pin which refusals apply to model choices and which apply only to provider tests. */
import { expect, it } from 'vitest';
import { providerChoiceRefusalSchema, providerForbiddenSchema } from '@opencrane/protocol-models-providers/refusals';

function refusalReasons()
{
  const choices = ['permission_denied', 'connection_not_ready', 'model_not_enabled'];
  for (const reason of choices)
  {
    const reply = providerForbiddenSchema.parse({ status: 'refused', reason });
    expect(reply).toEqual({ reason });
    expect(providerChoiceRefusalSchema.parse(reason)).toBe(reason);
  }
  const reason = 'unknown_price';
  expect(providerForbiddenSchema.parse({ reason })).toEqual({ reason });
  expect(providerChoiceRefusalSchema.safeParse(reason).success).toBe(false);
}

function unrelatedReasons()
{
  const refusals = [null, {}, { reason: 0 }, { reason: 'unrecognised' }, 'unknown_price'];
  for (const reply of refusals)
    expect(providerForbiddenSchema.safeParse(reply).success).toBe(false);
}

it('recognises a missing price without adding it to the binding reasons', refusalReasons);
it('never infers a specific cause from another refusal', unrelatedReasons);

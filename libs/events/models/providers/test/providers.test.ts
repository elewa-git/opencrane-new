/** @file Pin provider choices, verification outcomes and retirement rules for saved records. */
import { assert, it } from 'vitest';

import { providerModelIdSchema } from '../src/ids.ts';

import {
  providerBindingSchema,
  providerEvents,
  providerKeySchema,
  providerModelsSchema,
  providerRequestedSchema,
  providerResultSchema,
  providerRetiredSchema,
} from '../src/providers.ts';

const provider = { providerId: 'east', revision: 2, changedBy: 'lee' };
const model = 'model.v1';
const kinds = { assistant: 'assistant', silo_default: 'silo_default' } as const;
const states = { active: 'active', paused: 'paused' } as const;
const checks = { model: 'model', reachability: 'reachability' } as const;
const task = 'chat_turn';

function checksIdentifiers()
{
  assert.isTrue(providerModelIdSchema.safeParse(model).success);
  assert.isFalse(providerKeySchema.shape.providerId.safeParse(model).success);
  assert.isFalse(providerModelIdSchema.safeParse('model/one').success);
  const models = Array<string>(11);
  models.fill(model);
  const selected = { ...provider, models };
  assert.deepEqual(providerModelsSchema.parse(selected), selected);
  const tooMany = { ...selected, models: [...models, model] };
  assert.isFalse(providerModelsSchema.safeParse(tooMany).success);
}

function acceptsOnlyReferences()
{
  const saved = { ...provider, secretRef: 'secret:key-alias' };
  assert.deepEqual(providerKeySchema.parse(saved), saved);
  const raw = { ...provider, secretRef: 'raw value' };
  assert.isFalse(providerKeySchema.safeParse(raw).success);
  const extra = { ...saved, unexpected: true };
  assert.isFalse(providerKeySchema.safeParse(extra).success);
}

function keepsWireKeys()
{
  assert.deepEqual(providerBindingSchema.shape.kind.enum, kinds);
  assert.deepEqual(providerBindingSchema.shape.state.enum, states);
  assert.deepEqual(providerRequestedSchema.shape.kind.enum, checks);
  const outcomes = ['pass', 'fail', 'unknown', 'skipped', 'budget_refused'];
  assert.deepEqual(providerResultSchema.shape.outcome.options, outcomes);
}

function checksAmounts()
{
  const check = { ...provider, attemptId: 'verify-east', kind: checks.model, model };
  const paid = { ...check, reservedCents: 5 };
  assert.deepEqual(providerRequestedSchema.parse(paid), paid);
  const fractional = { ...check, reservedCents: 0.5 };
  assert.isFalse(providerRequestedSchema.safeParse(fractional).success);
  const passed = 'pass';
  const negative = { ...paid, settledCents: -1, outcome: passed };
  assert.isFalse(providerResultSchema.safeParse(negative).success);
}

const old = { providerId: provider.providerId, model, state: states.active, bindingSequence: 7 };
const pause = { state: states.paused, model };
const subject = { kind: kinds.assistant, dependantId: 'sam', task } as const;
const paused = { ...subject, old, next: pause };
const retirement = { ...provider, expectedProviderSequence: 8 };

function checksPauses()
{
  const saved = { ...retirement, choices: [paused] };
  assert.deepEqual(providerRetiredSchema.parse(saved), saved);
  const duplicate = { ...retirement, choices: [paused, paused] };
  assert.isFalse(providerRetiredSchema.safeParse(duplicate).success);
  const changed = { ...paused, next: { ...pause, model: 'different' } };
  const renamed = { ...retirement, choices: [changed] };
  assert.isFalse(providerRetiredSchema.safeParse(renamed).success);
}

function checksReplacements()
{
  const next = { state: states.active, providerId: 'west', model, revision: 1 };
  const replacement = { ...subject, old, next };
  const saved = { ...retirement, choices: [replacement] };
  assert.deepEqual(providerRetiredSchema.parse(saved), saved);
  const same = { ...next, providerId: provider.providerId };
  const loop = { ...retirement, choices: [{ ...replacement, next: same }] };
  assert.isFalse(providerRetiredSchema.safeParse(loop).success);
  const other = { ...old, providerId: 'north' };
  const wrong = { ...retirement, choices: [{ ...replacement, old: other }] };
  assert.isFalse(providerRetiredSchema.safeParse(wrong).success);
}

function checksStreams()
{
  const enabled = 'provider.managed_calls_enabled';
  const budget = 'budget';
  const settings = 'provider';
  assert.lengthOf(providerEvents, 10);
  for (const item of providerEvents)
  {
    const expected = item.type === enabled ? budget : settings;
    assert.equal(item.stream, expected);
  }
}

it('distinguishes model names from record IDs and limits selections', checksIdentifiers);
it('accepts a named key reference without extra fields', acceptsOnlyReferences);
it('preserves the lowercase choices used by Protocol and Web', keepsWireKeys);
it('checks reserved and settled costs in whole cents', checksAmounts);
it('keeps paused models and refuses duplicate retirement choices', checksPauses);
it('requires a distinct replacement and the correct old provider', checksReplacements);
it('keeps the managed calls switch on the budget stream', checksStreams);

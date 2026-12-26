/** @file Require every registered amount to use a whole, non-negative number of euro cents. */
import { assert, describe, it } from 'vitest';
import { z } from 'zod';
import { eventRegistry } from '@opencrane/events/registry';
import { centsSchema } from '@opencrane/events-fields';
import { declaredProperties, definitionFor, schemaFields, withField } from './record.ts';

const observed = 'effect.observed';
const ceilingSet = 'budget.ceiling_set';
const reserved = 'budget.reserved';
const settled = 'budget.settled';
const tax = 'taxCents';
const amountFields: Array<[type: string, field: string]> = [
  [observed, 'costCents'],
  [ceilingSet, 'ceilingCents'],
  [reserved, 'amountCents'],
  [settled, 'settledCents'],
];

function rejectedFields(type: string, field: string, value: number | string): string[]
{
  const { dataSchema, example } = definitionFor(type);
  const original = dataSchema.safeParse(example);
  assert.isTrue(original.success);

  const candidate = { ...example, [field]: value };
  const result = dataSchema.safeParse(candidate);
  if (result.success)
    return [];

  const names = new Set<string>();
  for (const issue of result.error.issues)
    names.add(String(issue.path[0]));
  const rejected = Array.from(names);
  return rejected.sort();
}

function countsIntegerCents(type: string, field: string)
{
  const invalid = [0.1 + 0.2, 1.5, -1, 2 ** 53, Number.NaN, Number.POSITIVE_INFINITY, '150'];
  for (const amount of invalid)
    assert.deepEqual(rejectedFields(type, field, amount), [field]);

  for (const amount of [0, 150, Number.MAX_SAFE_INTEGER])
    assert.deepEqual(rejectedFields(type, field, amount), []);
}

function checkAmounts()
{
  it.each(amountFields)('%s counts %s in integer cents', countsIntegerCents);
}
describe('amounts are whole euro cents', checkAmounts);

const centsSuffix = 'cents';
const identifierSuffix = 'id';
const integerShape = 'integer';
const moneyWords = new Set([
  'eur', 'euro', 'euros', 'minor', 'units', 'cost', 'price', 'amount', 'fee', 'spend', 'spent',
  'charge', 'budget', 'ceiling', 'limit', 'reserved', 'settled', 'balance', 'total',
]);

function namesAmount(word: string)
{
  return moneyWords.has(word);
}

function moneyFieldsNotInCents(schema: z.ZodType)
{
  const fields = declaredProperties(schemaFields(schema));
  const invalid: string[] = [];
  for (const [name] of fields) {
    const separated = name.replace(/([a-z\d])([A-Z])/g, '$1_$2');
    const lowerCase = separated.toLowerCase();
    const words = lowerCase.split('_');
    const suffix = words.at(-1);
    if (words.some(namesAmount) && suffix !== centsSuffix && suffix !== identifierSuffix)
      invalid.push(name);
  }
  return invalid;
}

function validCentsShape(shape: z.JSONType)
{
  if (typeof shape !== 'object' || shape === null || Array.isArray(shape))
    return false;
  const minimum = shape['minimum'];
  const exclusiveMinimum = shape['exclusiveMinimum'];
  const nonnegative = typeof minimum === 'number' && minimum >= 0;
  const positive = typeof exclusiveMinimum === 'number' && exclusiveMinimum >= 0;
  return shape['type'] === integerShape && (nonnegative || positive);
}

function centsFieldsWithWrongShape(schema: z.ZodType)
{
  const fields = declaredProperties(schemaFields(schema));
  const invalid: string[] = [];
  for (const [name, shape] of fields) {
    if (name.endsWith('Cents') && !validCentsShape(shape))
      invalid.push(name);
  }
  return invalid;
}

function centsField([name]: [string, z.JSONType])
{
  return name.endsWith('Cents');
}

function findAmounts()
{
  const types: string[] = [];
  for (const entry of eventRegistry) {
    const fields = declaredProperties(schemaFields(entry.dataSchema));
    if (fields.some(centsField))
      types.push(entry.type);
  }
  return types;
}

const typesCarryingCents = findAmounts();

function includesKnownAmounts()
{
  assert.includeMembers(typesCarryingCents, [observed, ceilingSet, reserved, settled]);
}

function requiresCentsNames()
{
  for (const entry of eventRegistry)
    assert.deepEqual(moneyFieldsNotInCents(entry.dataSchema), [], entry.type);
}

function requiresCentsBounds()
{
  for (const type of typesCarryingCents) {
    const entry = definitionFor(type);
    assert.deepEqual(centsFieldsWithWrongShape(entry.dataSchema), [], type);
  }
}

function checkRegistry()
{
  it('finds the event types that carry an amount, so the checks below do not run over nothing',
    includesKnownAmounts);
  it('declares no money field that is not named in cents', requiresCentsNames);
  it('makes every ...Cents field a whole, non-negative number', requiresCentsBounds);
}
describe('every event schema in the registry', checkRegistry);

function refusesBadName(name: string)
{
  const schema = withField(observed, name, z.number());
  assert.deepEqual(moneyFieldsNotInCents(schema), [name]);
}

function permitsHarmlessName(name: string)
{
  const schema = z.strictObject({ [name]: z.string() });
  assert.deepEqual(moneyFieldsNotInCents(schema), []);
}

function refusesBadAmount(_shape: string, field: z.ZodType)
{
  const schema = withField(reserved, tax, field);
  assert.deepEqual(centsFieldsWithWrongShape(schema), [tax]);
}

function acceptsPositiveAmount(field: z.ZodType)
{
  const schema = withField(reserved, tax, field);
  assert.deepEqual(centsFieldsWithWrongShape(schema), []);
}

function acceptsActualAmounts()
{
  requiresCentsBounds();
  acceptsPositiveAmount(centsSchema);
}

function checkInvalidSchemas()
{
  const badNames = [
    'costEur', 'amountMinorUnits', 'cost_eur', 'priceEur', 'price',
    'totalAmount', 'limit', 'balance', 'feeEuros',
  ];
  it.each(badNames)('effect.observed refuses an amount field named "%s"', refusesBadName);
  const harmless = ['rootBudgetId', 'reservationId', 'payingGroupId', 'toolCount'];
  it.each(harmless)('still allows the harmless name "%s"', permitsHarmlessName);

  const number = z.number();
  const integer = z.int();
  const nonnegative = integer.nonnegative();
  const invalid: Array<[shape: string, field: z.ZodType]> = [
    ['a float', number],
    ['a float with a lower bound', number.nonnegative()],
    ['an integer with no lower bound', integer],
    ['a negative-only integer', integer.max(-1)],
    ['an integer allowing minus one', integer.gt(-2)],
    ['a string', z.string()],
    ['a number or a string', z.union([nonnegative, z.string()])],
  ];
  it.each(invalid)('budget.reserved refuses a "taxCents" field that is %s', refusesBadAmount);

  const atLeastOne = integer.min(1);
  const positiveAmounts = [atLeastOne.max(1000), integer.positive()];
  it.each(positiveAmounts)('accepts a stricter positive cents bound', acceptsPositiveAmount);
  it('accepts the real schemas and a new whole, non-negative amount, ' +
    'so the cases above fail only because of the added field', acceptsActualAmounts);
}
describe('the money checks catch a bad field added to a real event type', checkInvalidSchemas);

import { assert, it } from 'vitest';
import { z } from 'zod';
import { continuation as calls, SpendingRestart as RestartCalls }
  from '../src/budgets/accounting/spending-calls-cursor.ts';
import { continuation as effects, SpendingRestart as RestartEffects }
  from '../src/budgets/accounting/spending-effects-cursor.ts';
import { continuation as current, SpendingRestart as RestartCurrent }
  from '../src/budgets/accounting/current-effects-cursor.ts';
import { parseSpendingPosition, spendingPositionSchema }
  from '../src/budgets/accounting/spending-position.validator.ts';

const binding = 'selected-report';
const schema = spendingPositionSchema(binding);

/** A projection can start at generation zero. The first event still has position one. */
function _readFirstPosition()
{
  const saved = [binding, 0, 1];
  const bytes = Buffer.from(JSON.stringify(saved));
  const position = parseSpendingPosition(schema, bytes);
  assert.deepEqual(position, saved);
}

it('accepts generation zero and the first saved position', _readFirstPosition);

const invalidPositions = [
  JSON.stringify(['another-report', 0, 1]),
  JSON.stringify([binding, -1, 1]),
  JSON.stringify([binding, 0.5, 1]),
  JSON.stringify([binding, 0, 0]),
  JSON.stringify([binding, 0, 1.5]),
  JSON.stringify([binding, 0, '1']),
  JSON.stringify([binding, 0, 1, 2]),
];

/** Defer the read so each example can check the kind of failure. */
function _readSavedText(text: string)
{
  const bytes = Buffer.from(text);

  function readPosition()
  {
    return parseSpendingPosition(schema, bytes);
  }

  return readPosition;
}

/** Reject another report and malformed positions before reading its next page. */
function _rejectInvalidPosition(text: string)
{
  const read = _readSavedText(text);
  assert.throws(read, z.ZodError);
}

it.each(invalidPositions)('rejects an invalid spending position %s', _rejectInvalidPosition);

/** Leave malformed JSON to the caller that owns the restart response. */
function _rejectIncompleteJson()
{
  const read = _readSavedText('[');
  assert.throws(read, SyntaxError);
}

it('keeps a JSON failure distinct from a tuple validation error', _rejectIncompleteJson);

const secret = 'test-page-key';
const silo = 'test-silo';

function resumeCalls()
{
  const query = { limit: 5, payingGroupId: 'team', assistantId: 'agent', month: '2026-10' };
  const first = calls(secret, silo, query);
  const continuation = first.next(0, 8);
  const next = { ...query, continuation, limit: 10 };
  const page = calls(secret, silo, next);
  assert.strictEqual(page.after, 8);
  assert.strictEqual(page.generation, 0);

  function anotherAssistant()
  {
    const changed = { ...next, assistantId: 'other' };
    return calls(secret, silo, changed);
  }
  assert.throws(anotherAssistant, RestartCalls);
}

it('resumes calls after a page size change and restarts for another assistant', resumeCalls);

function resumeEffects()
{
  const query = { limit: 5, permitId: 'permit' };
  const first = effects(secret, silo, query);
  const continuation = first.next(4, 16);
  const next = { ...query, continuation, limit: 10 };
  const page = effects(secret, silo, next);
  assert.strictEqual(page.after, 16);
  assert.strictEqual(page.generation, 4);

  function anotherPermit()
  {
    const changed = { ...next, permitId: 'other' };
    return effects(secret, silo, changed);
  }
  assert.throws(anotherPermit, RestartEffects);
}

it('resumes recorded changes and restarts for another permit', resumeEffects);

function resumeCurrent()
{
  const query = { limit: 5 };
  const first = current(secret, silo, query);
  const continuation = first.next(3, 9);
  const next = { ...query, continuation };
  const page = current(secret, silo, next);
  assert.strictEqual(page.after, 9);
  assert.strictEqual(page.generation, 3);

  function anotherLimit()
  {
    const changed = { ...next, limit: 10 };
    return current(secret, silo, changed);
  }
  assert.throws(anotherLimit, RestartCurrent);
}

it('restarts the current charges report after a page size change', resumeCurrent);

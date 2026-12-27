/** @file Exercise spending report restarts, signed positions and parser failures. */
import { assert, it, vi } from 'vitest';
import { z } from 'zod';
import { continuation as calls, SpendingRestart as RestartCalls }
  from '../src/spending-calls-cursor.ts';
import { continuation as effects, SpendingRestart as RestartEffects }
  from '../src/spending-effects-cursor.ts';
import { continuation as current, SpendingRestart as RestartCurrent }
  from '../src/current-effects-cursor.ts';
import { parseSpendingPosition, spendingPositionSchema }
  from '../src/spending-position.validator.ts';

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

// Preserve the saved text of a page issued before a reader or writer is upgraded.
const savedCalls = 'WyJkMzk2YjZjMzBiNWM1ODJjMDQ0MjJiYWU5Njk5ODRiNzMxZDY4NjFlMWNkZGExZWYx'
  + 'ZjVmM2Y4YjE2NDAxOGZjIiwzLDI3XQ.beiq5Utv8zU1UP0k-8hht5ox4PYOWxacf3C8CZpizsk';
const savedEffects = 'WyI0NDgyZDQ4NDg1NWU3ODJkNmQyZDJhMWE3ZTMwM2Q2NDk1MDhkOTcxYTVkZTBj'
  + 'NGMxMmJiNjBiNGNmNDkyY2Q0IiwzLDI3XQ.tsoyi7h71a2fAGzypT_3kDDCBvuIXeWMuN7crtMp_jU';
const savedCurrent = 'WyJiNzBjMDZiMDQ3NDMwMjA5MWYwOTNiZDc5ZTA5YTA5NDYwOGQ2OTU5MGM2ODRk'
  + 'ZDcwNzgxNGYxNTZkOTIzNDY3IiwzLDI3XQ.IE_cgeJXR3G6-w6gHZ4c1PtQ9e7I6jO1N_Ca_obytnU';

function keepSavedPositions()
{
  const query = { limit: 5 };
  const callPage = calls(secret, silo, query);
  const changesPage = effects(secret, silo, query);
  const currentPage = current(secret, silo, query);
  assert.strictEqual(callPage.next(3, 27), savedCalls);
  assert.strictEqual(changesPage.next(3, 27), savedEffects);
  assert.strictEqual(currentPage.next(3, 27), savedCurrent);
}

it('keeps all three saved page formats readable across upgrades', keepSavedPositions);

function keepSignatureEncoding()
{
  const callQuery = { limit: 5, continuation: savedCalls + '=' };
  const changesQuery = { limit: 5, continuation: savedEffects + '=' };
  const callPage = calls(secret, silo, callQuery);
  const changesPage = effects(secret, silo, changesQuery);
  assert.strictEqual(callPage.after, 27);
  assert.strictEqual(changesPage.after, 27);

  function paddedCurrentPage()
  {
    const query = { limit: 5, continuation: savedCurrent + '=' };
    return current(secret, silo, query);
  }
  assert.throws(paddedCurrentPage, RestartCurrent);
}

it('requires unpadded signature text only for current charges', keepSignatureEncoding);

function distinctRestarts()
{
  const otherPage = { limit: 5, continuation: savedCurrent };

  function useCurrentForCalls()
  {
    return calls(secret, silo, otherPage);
  }
  function useCurrentForEffects()
  {
    return effects(secret, silo, otherPage);
  }
  function anotherSilo()
  {
    return current(secret, 'another-silo', otherPage);
  }
  assert.throws(useCurrentForCalls, RestartCalls);
  assert.throws(useCurrentForEffects, RestartEffects);
  assert.throws(anotherSilo, RestartCurrent);
  assert.notStrictEqual(RestartCalls, RestartEffects);
  assert.notStrictEqual(RestartCurrent, RestartEffects);
  assert.notStrictEqual(RestartCalls, RestartCurrent);
}

it('reports a restart for the report being read', distinctRestarts);

/** Keep the parser failure attached to the correct report's restart signal. */
function _preserveParseFailure()
{
  const query = { limit: 5 };
  const page = calls(secret, silo, query);
  const continuation = page.next(1, 0);
  try
  {
    calls(secret, silo, { ...query, continuation });
    assert.fail('The saved position must be positive');
  }
  catch (failure)
  {
    assert.instanceOf(failure, RestartCalls);
    assert.instanceOf(failure.cause, z.ZodError);
  }
}

/** Simulate a parser that rejects with a primitive instead of throwing a SyntaxError. */
function _normaliseParseFailure()
{
  const query = { limit: 5 };
  const page = calls(secret, silo, query);
  const continuation = page.next(1, 2);
  const rejected = 'invalid input';

  // An aborted signal rethrows its original reason even when the caller supplied plain text.
  const aborted = AbortSignal.abort(rejected);
  function rejectInput(): void
  {
    aborted.throwIfAborted();
  }
  const parser = vi.spyOn(JSON, 'parse');
  parser.mockImplementationOnce(rejectInput);
  try
  {
    calls(secret, silo, { ...query, continuation });
    assert.fail('The parser rejected the saved position');
  }
  catch (failure)
  {
    assert.instanceOf(failure, RestartCalls);
    assert.instanceOf(failure.cause, Error);
    assert.strictEqual(failure.cause.cause, rejected);
  }
  finally
  {
    parser.mockRestore();
  }
}

it('keeps the validation error when a signed call position is invalid', _preserveParseFailure);
it('keeps a non-error parser rejection inside the restart cause', _normaliseParseFailure);

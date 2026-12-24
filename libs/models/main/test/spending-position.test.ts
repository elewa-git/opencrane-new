import { expect, it } from 'vitest';
import { z } from 'zod';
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
  expect(position).toEqual(saved);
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
  expect(read).toThrow(z.ZodError);
}

it.each(invalidPositions)('rejects an invalid spending position %s', _rejectInvalidPosition);

/** Leave malformed JSON to the caller that owns the restart response. */
function _rejectIncompleteJson()
{
  const read = _readSavedText('[');
  expect(read).toThrow(SyntaxError);
}

it('keeps a JSON failure distinct from a tuple validation error', _rejectIncompleteJson);

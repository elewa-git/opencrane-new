/** @file Keep catalogue refresh and tool delivery in agreement about revision support. */
import { assert, it } from 'vitest';

import { revisionContract } from '../src/mcp-catalogue.ts';

/** A missing declaration leaves the gateway without a precondition for a send. */
function absentRevision()
{
  const examples = [
    undefined,
    '{}',
    '{"capabilities":{"experimental":[]}}',
    '{"capabilities":{"experimental":{"other":{}}}}',
    '{"io.opencrane/expectedRevision":{}}',
  ];
  for (const discovery of examples)
  {
    assert.isUndefined(revisionContract(discovery));
  }
}

/** Preserve large revision values and compare declarations independently of field order. */
function declaredRevision()
{
  const first = '{"z":9007199254740993,"a":1}';
  const second = '{"a":1,"z":9007199254740993}';
  const prefix = '{"capabilities":{"experimental":{"io.opencrane/expectedRevision":';
  assert.equal(revisionContract(prefix + first + '}}}'), second);
  assert.equal(revisionContract(prefix + second + '}}}'), second);
  assert.equal(revisionContract(prefix + '{} }}}'), '{}');
}

/** Duplicate keys cannot be resolved by picking the final declaration. */
function ambiguousRevision()
{
  const repeated = '"io.opencrane/expectedRevision":{}';
  const discovery = '{"capabilities":{"experimental":{' + repeated + ',' + repeated + '}}}';
  function read()
  {
    return revisionContract(discovery);
  }
  assert.throws(read, 'Invalid or ambiguous JSON');
}

it('finds no revision outside the experimental capability', absentRevision);
it('preserves the declared revision without rounding it', declaredRevision);
it('refuses an ambiguous capability', ambiguousRevision);

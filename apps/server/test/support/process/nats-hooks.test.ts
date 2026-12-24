/** @file Keep shutdown checks attached to exactly one NATS close and append. */

import assert from 'node:assert/strict';
import { it } from 'vitest';
import { natsHookTargets } from './nats-hooks.ts';

const close = 'close: () => connection.close()';
const append = 'async append(command: AppendCommand): Promise<AppendResult>';
const beforeBrace = [' ', '\n  '];

function checksSignature(space: string)
{
  const signature = append + space + '{';
  const source = [close, signature].join('\n');
  const targets = natsHookTargets(source);
  assert.equal(targets.close, close);
  assert.equal(targets.append, signature);
}

it.each(beforeBrace)('preserves the exact signature with %j before the brace', checksSignature);

const signature = append + '\n  {';
const invalidTargets = [
  { problem: 'missing close', lines: [signature] },
  { problem: 'missing append', lines: [close] },
  { problem: 'duplicate close', lines: [close, close, append + ' {'] },
  { problem: 'duplicate append', lines: [close, signature, append + ' {'] },
];

function refusesInvalidTarget(example: (typeof invalidTargets)[number])
{
  const source = example.lines.join('\n');

  function findTargets()
  {
    return natsHookTargets(source);
  }

  assert.throws(findTargets, /NATS fault hook requires exactly one/u);
}

it.each(invalidTargets)('refuses a $problem target', refusesInvalidTarget);

/** @file Check that both Memory input paths honour the same validator. */
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';

import { memoryForgetCommandSchema } from '@opencrane/protocol-memory-changes/forget';
import { MemoryRefused } from '@opencrane/memory';

import { readCommandBody, readChangeTarget } from '../src/command-input.ts';

const deletion = { commandId: 'request', expectedRevision: 1 };
const target = { scopeId: 'personal', memoryId: 'fact_1' };

/** Check raw fields only when Memory asks for them and return the validator's output. */
function readsAtMostOnce()
{
  let reads = 0;
  function read<Output, Input>(validator: z.ZodType<Output, Input>)
  {
    reads++;
    return validator.safeParse(deletion);
  }
  const schema = memoryForgetCommandSchema.transform(nextRevision);
  const result = readCommandBody(read, schema);
  assert.equal(result, 2);
  assert.equal(reads, 1);
}

/** A transformed command can return a different type from its input. */
function nextRevision(command: typeof deletion)
{
  return command.expectedRevision + 1;
}

/** Passing a typed value directly must still check the revision at runtime. */
function checksDirectCommand()
{
  const invalid = { ...deletion, expectedRevision: 0 };
  function parseInvalid()
  {
    return readCommandBody(invalid, memoryForgetCommandSchema);
  }
  assert.throws(parseInvalid, z.ZodError);
  assert.deepEqual(readCommandBody(deletion, memoryForgetCommandSchema), deletion);
}

/** Keep a bad path indistinguishable from a refused request. */
function refusesBadPath()
{
  function malformed<Output, Input>(validator: z.ZodType<Output, Input>)
  {
    return validator.safeParse({ ...target, memoryId: 'invalid/id' });
  }
  function checkTarget()
  {
    return readChangeTarget(malformed);
  }
  assert.throws(checkTarget, MemoryRefused);
  assert.deepEqual(readChangeTarget(target), target);
}

/** HTTP callers need a validation error for a bad body once access has passed. */
function refusesBadCommand()
{
  function malformed<Output, Input>(validator: z.ZodType<Output, Input>)
  {
    return validator.safeParse({ ...deletion, requester: 'other' });
  }
  function checkCommand()
  {
    return readCommandBody(malformed, memoryForgetCommandSchema);
  }
  assert.throws(checkCommand, z.ZodError);
}

it('returns the transformed result after one read', readsAtMostOnce);
it('checks a directly supplied command', checksDirectCommand);
it('refuses a malformed path without revealing the fact', refusesBadPath);
it('preserves a body validation error', refusesBadCommand);

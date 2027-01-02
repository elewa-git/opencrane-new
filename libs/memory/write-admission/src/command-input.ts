/** @file Apply the Memory command validator when the caller is allowed to read the request. */
import type { ZodType } from 'zod';

import { MemoryRefused } from '@opencrane/memory';
import { memoryChangeTargetSchema } from '@opencrane/protocol-memory-changes/target';
import type { MemoryChangeTarget } from '@opencrane/protocol-memory-changes/types';

import type { MemoryInput } from './command-input.types.ts';

/** Apply the same validator to a direct command and a deferred request. */
function checkInput<Output, Input extends object>(
  source: MemoryInput<Input>,
  validator: ZodType<Output, Input>,
)
{
  if (typeof source === 'function')
    return source(validator);
  return validator.safeParse(source);
}

/** Keep a missing or malformed path indistinguishable from a refusal. */
export function readChangeTarget(source: MemoryInput<MemoryChangeTarget>): MemoryChangeTarget
{
  const result = checkInput(source, memoryChangeTargetSchema);
  if (!result.success)
    throw new MemoryRefused();
  return result.data;
}

/** Only check private content once the caller has permission to change the scope. */
export function readCommandBody<Output, Input extends object>(
  source: MemoryInput<Input>,
  validator: ZodType<Output, Input>,
): Output
{
  const result = checkInput(source, validator);
  if (!result.success)
    throw result.error;
  return result.data;
}

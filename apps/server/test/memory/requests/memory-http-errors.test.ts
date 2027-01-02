import { expect, it } from 'vitest';
import { z } from 'zod';

import { MemoryRefused } from '@opencrane/memory';
import { changeParams } from '@opencrane/memory-changes/command-status';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { PayingGroupRefused } from '@opencrane/people-access/paying-group';

import { memoryHttpFailure } from '../../../src/memory/http-failure.ts';
import { OutcomeSample, ReasonSample } from '../../support/memory/http/examples.ts';

const denials = [
  new MemoryRefused('Private scope'),
  new MemberAccessRefused('Private member'),
  new PayingGroupRefused('Private group'),
];

/** Hide which grant was refused and which scopes exist. */
function hidesDenial(error: Error)
{
  const failure = memoryHttpFailure(error);
  const response = expect(failure);
  response.toEqual({ statusCode: 404, body: { status: OutcomeSample.Refused } });
}
it.each(denials)('conceals the reason for a denied Memory request', hidesDenial);

/** Preserve the status used by clients that must correct a request or reload a fact. */
function distinguishesBadInput()
{
  const invalid = memoryHttpFailure(new z.ZodError([]));
  const stale = memoryHttpFailure(new MemoryConflict('Private fact'));
  const invalidResponse = expect(invalid);
  invalidResponse.toEqual({ statusCode: 422, body: { status: OutcomeSample.Refused } });
  const staleResponse = expect(stale);
  staleResponse.toEqual({ statusCode: 409, body: { status: OutcomeSample.Refused } });
}
it('distinguishes invalid input from a stale revision', distinguishesBadInput);

const scopeId = 'a1'.repeat(32);
const commandId = 'save-fact_7';

/** Recover a receipt only when both path identifiers are present and valid. */
function acceptsCommandPath()
{
  const path = { scopeId, commandId };
  const parsed = changeParams.parse(path);
  const accepted = expect(parsed);
  accepted.toEqual(path);
}
it('accepts the scope and command id used to recover a Memory receipt', acceptsCommandPath);

const invalidPaths = [
  { scopeId: scopeId.slice(1), commandId },
  { scopeId: scopeId + 'a', commandId },
  { scopeId: scopeId.toUpperCase(), commandId },
  { scopeId: 'x'.repeat(64), commandId },
  { scopeId, commandId: '' },
  { scopeId, commandId: 'a'.repeat(201) },
  { scopeId, commandId: 'save/fact' },
  { scopeId, commandId, extra: true },
];

/** Return the same refusal for invalid lengths, unsupported characters and extra fields. */
function refusesCommandPath(path: typeof invalidPaths[number])
{
  const result = changeParams.safeParse(path);
  if (result.success)
    throw new Error('Unexpected success for an invalid Memory command path');
  const failure = memoryHttpFailure(result.error);
  const response = expect(failure);
  response.toEqual({ statusCode: 422, body: { status: OutcomeSample.Refused } });
}
it.each(invalidPaths)('rejects a malformed Memory command path %j', refusesCommandPath);

/** Never return provider text, even if the provider throws a value other than an Error. */
function hidesDependencyFailure(error: Error | undefined)
{
  const failure = memoryHttpFailure(error);
  const body = { status: OutcomeSample.Unavailable, reason: ReasonSample.MemoryUnavailable };
  const response = expect(failure);
  response.toEqual({ statusCode: 503, body });
}
it.each([new Error('Private dependency error'), undefined])(
  'keeps dependency failures separate from lost access', hidesDependencyFailure,
);

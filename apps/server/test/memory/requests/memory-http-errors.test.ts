import { expect, it } from 'vitest';
import { z } from 'zod';

import { MemoryRefused } from '@opencrane/memory';
import { MemoryConflict } from '@opencrane/memory-history';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { PayingGroupRefused } from '@opencrane/people/paying-group';

import { memoryHttpFailure } from '../../../src/memory/http-failure.ts';

const denials = [
  new MemoryRefused('Private scope'),
  new MemberAccessRefused('Private member'),
  new PayingGroupRefused('Private group'),
];

/** Hide which grant was refused and which scopes exist. */
function hidesDenial(error: Error)
{
  const failure = memoryHttpFailure(error);
  expect(failure).toEqual({ statusCode: 404, body: { status: 'refused' } });
}
it.each(denials)('conceals the reason for a denied Memory request', hidesDenial);

/** Preserve the status used by clients that must correct a request or reload a fact. */
function distinguishesBadInput()
{
  const invalid = memoryHttpFailure(new z.ZodError([]));
  const stale = memoryHttpFailure(new MemoryConflict('Private fact'));
  expect(invalid).toEqual({ statusCode: 422, body: { status: 'refused' } });
  expect(stale).toEqual({ statusCode: 409, body: { status: 'refused' } });
}
it('distinguishes invalid input from a stale revision', distinguishesBadInput);

/** Never return provider text, even if the provider throws a value other than an Error. */
function hidesDependencyFailure(error: Error | undefined)
{
  const failure = memoryHttpFailure(error);
  const body = { status: 'unavailable', reason: 'memory_unavailable' };
  expect(failure).toEqual({ statusCode: 503, body });
}
it.each([new Error('Private dependency error'), undefined])(
  'keeps dependency failures separate from lost access', hidesDependencyFailure,
);

import { assert, it } from 'vitest';
import { childRetryInputSchema } from '../src/child-requests.ts';

const references = { retryId: 'retry', failureEventId: 'failure' };
const changes = [
  { allowanceBoundCents: 9999 },
  { participantIds: ['mallory'] },
  { sourceMessageId: 'other' },
  { text: 'private canary' },
];

/** A retry must never replace the choices approved for the original request. */
function rejectsExtraFields(patch: typeof changes[number]): void
{
  const result = childRetryInputSchema.safeParse({ ...references, ...patch });
  assert.isFalse(result.success);
}

it.each(changes)('rejects changes to the saved request in retry input: %j', rejectsExtraFields);

/** Accept a new retry ID only with its saved failure reference. */
function acceptsReferences(): void
{
  assert.deepEqual(childRetryInputSchema.parse(references), references);
}

it('accepts only the two retry references', acceptsReferences);

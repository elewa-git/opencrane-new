import { assert, it } from 'vitest';
import { onboardingEntrySchema } from '@opencrane/protocol-agents-onboarding/entry';

/** Allow Server to add fields without changing the page Web opens. */
function recognisedDestination(next: string): void
{
  const reply = { next, note: 'Ignore additional fields' };
  const result = onboardingEntrySchema.parse(reply);
  assert.deepEqual(result, { next });
}

/** Refuse arbitrary destinations even if they resemble a local page. */
function rejectUnexpectedDestination(next: string | null | undefined): void
{
  const result = onboardingEntrySchema.safeParse({ next });
  assert.isFalse(result.success);
}

it.each(['survey', 'persona', 'welcome', 'workspace'])(
  'accepts the next page %s', recognisedDestination);

it.each(['/workspace', 'https://outside.invalid', 'other', null, undefined])(
  'rejects an unexpected page %s', rejectUnexpectedDestination);

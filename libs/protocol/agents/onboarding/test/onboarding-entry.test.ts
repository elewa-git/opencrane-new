import { expect, it } from 'vitest';
import { onboardingEntrySchema } from '@opencrane/protocol-agents-onboarding/progress';

function recognisedDestination(next: string) {
  const reply = { next, note: 'Ignore additional fields' };
  expect(onboardingEntrySchema.parse(reply)).toEqual({ next });
}

function rejectUnexpectedDestination(next: string | null | undefined) {
  expect(onboardingEntrySchema.safeParse({ next }).success).toBe(false);
}

it.each(['survey', 'persona', 'welcome', 'workspace'])(
  'accepts the next page %s', recognisedDestination);

it.each(['/workspace', 'https://outside.invalid', 'other', null, undefined])(
  'rejects an unexpected page %s', rejectUnexpectedDestination);

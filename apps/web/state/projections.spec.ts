import { expect, it } from 'vitest';
import { bothProjectionsCurrent } from './projections';

function checkProgress(content: string, iam: string, expected: boolean)
{
  const progress = { content, iam };
  expect(bothProjectionsCurrent(progress)).toBe(expected);
}

it.each<[string, string, boolean]>([
  ['current', 'current', true],
  ['current', 'applying', false],
  ['applying', 'current', false],
  ['applying', 'applying', false],
  ['current', 'not_required', false],
  ['current', 'future_state', false],
  ['future_state', 'current', false],
])('checks both content %s and access %s before confirming a change', checkProgress);

function missingProgress()
{
  expect(bothProjectionsCurrent(undefined)).toBe(false);
}

it('keeps a change pending if its receipt has no projection status', missingProgress);

/** @file Pin the service status names independently of the browser’s local notices. */

import { assert, it } from 'vitest';
import { sharedStateKindSchema } from '../src/shared-state.ts';

const statuses = [
  'not_configured', 'draft', 'checking', 'needs_input', 'ready',
  'failed', 'unknown', 'access_changed', 'disabled',
] as const;

function acceptedResults(): void
{
  assert.sameMembers(sharedStateKindSchema.options, [...statuses]);
  for (const value of statuses) {
    const result = sharedStateKindSchema.parse(value);
    assert.strictEqual(result, value);
  }
}

function missingOrLocalResult(): void
{
  const missing = sharedStateKindSchema.safeParse(undefined);
  const browserOnly = sharedStateKindSchema.safeParse('applying');
  assert.isFalse(missing.success);
  assert.isFalse(browserOnly.success);
}

it('recognises every service result including an unconfirmed one', acceptedResults);
it('rejects a missing result and a browser-only notice', missingOrLocalResult);

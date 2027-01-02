import { expect, it } from 'vitest';
import { chatListChangedSchema } from '../src/directory.ts';

function readsOnlyTheListChange()
{
  const saved = { status: 'list_changed' };
  expect(chatListChangedSchema.parse({ ...saved, details: 1 })).toEqual(saved);
  const failures = [null, [], 'list_changed', { status: 1 }, { status: 'conflict' }];
  for (const failure of failures)
    expect(chatListChangedSchema.safeParse(failure).success).toBe(false);
}

it('distinguishes a changed list from an unrelated conflict', readsOnlyTheListChange);

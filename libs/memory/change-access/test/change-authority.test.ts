/** @file Distinguish confirmed loss of access from an interruption during a write. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { MemoryRefused } from '@opencrane/memory';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';

import { changeRefused } from '../src/change-authority.ts';

/** Exercise the exact message returned when a grant changes during the write. */
const changedGrant = 'Authority changed';

/** All four denials must survive an unavailable dependency during a write. */
function recognisesDenials()
{
  const denials: Error[] = [
    new MemoryRefused(),
    new MemberAccessRefused(),
    new AuthorityRefused(),
    new Error(changedGrant),
  ];

  for (const denial of denials)
    assert.equal(changeRefused(denial), true);
}

/** An interrupted read gives no evidence that the member lost access. */
function separatesOutages()
{
  const outage = new Error('Memory unavailable');
  assert.equal(changeRefused(outage), false);
}

it('recognises a refusal or a change to the original permissions', recognisesDenials);
it('keeps a failed check separate from a confirmed denial', separatesOutages);

/** @file Distinguish confirmed loss of access from an interruption during a write. */
import { expect, it } from 'vitest';
import { AuthorityRefused } from '@opencrane/authz/checks/authority';
import { MemoryRefused } from '@opencrane/memory';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { changeRefused } from '../src/change-authority.ts';

/** All four denials must survive an unavailable dependency during a write. */
function recognisesDenials()
{
  const denials = [
    new MemoryRefused(),
    new MemberAccessRefused(),
    new AuthorityRefused(),
    new Error('Authority changed'),
  ];

  for (const denial of denials)
    expect(changeRefused(denial)).toBe(true);
}

/** An interrupted read gives no evidence that the member lost access. */
function separatesOutages()
{
  const outage = new Error('Memory unavailable');
  expect(changeRefused(outage)).toBe(false);
}

it('recognises a refusal or a change to the original permissions', recognisesDenials);
it('keeps a failed check separate from a confirmed denial', separatesOutages);

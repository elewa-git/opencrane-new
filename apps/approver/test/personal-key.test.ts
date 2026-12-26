/** @file Check which personal key references Approver can use to inspect a saved grant. */

import assert from 'node:assert/strict';

import { afterEach, expectTypeOf, it, vi } from 'vitest';

import { privateChatHistory } from '@opencrane/models/testing/admission';
import type { KeyCheckReference } from '@opencrane/tools-credentials-verification/check.types';

import { personalKeyApproval } from '../src/personal-key.ts';

afterEach(vi.restoreAllMocks);

const reference = {
  silo: 'one', memberId: 'alice', serverId: 'reviews', connectionId: 'personal', sequence: 12,
};

/** Keep all credential material and caller-selected destinations out of permission checks. */
async function rejectsOverrides()
{
  const actual = expectTypeOf<KeyCheckReference>();
  actual.toEqualTypeOf<typeof reference>();
  const { store, binding } = privateChatHistory();
  const read = vi.spyOn(store, 'readStream');
  const head = vi.spyOn(store, 'head');
  const approve = personalKeyApproval(store, binding);
  const fields = [
    { material: 'synthetic-example' },
    { headers: {} },
    { locator: 'https://unreviewed.example' },
    { toolName: 'change' },
    { sequence: 0 },
    { silo: 'another' },
  ];
  for (const override of fields)
  {
    const request = { ...reference, ...override };
    await assert.rejects(approve(request), /Identity check unavailable/);
  }
  assert.equal(read.mock.calls.length, 0);
  assert.equal(head.mock.calls.length, 0);
}

it('rejects a malformed or extended reference before reading authority', rejectsOverrides);

/** Keep membership refusals ahead of grant errors and preserve the original error otherwise. */
async function grantFailure()
{
  const { store, binding } = privateChatHistory();
  const approve = personalKeyApproval(store, binding);
  const read = vi.spyOn(store, 'readStream');
  const failure = new Error('Cannot read the grant');
  function unavailable(): never
  {
    throw failure;
  }

  const sequence = await store.head();
  const member = { ...reference, sequence };
  const absent = { ...member, memberId: 'removed' };
  read.mockImplementationOnce(unavailable);
  await assert.rejects(approve(member), failure);
  read.mockImplementationOnce(unavailable);
  await assert.rejects(approve(absent), /Active silo membership required/);
}
it('checks membership before exposing a failed grant read', grantFailure);

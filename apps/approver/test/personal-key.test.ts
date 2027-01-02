/** @file Check which personal key references Approver can use to inspect a saved grant. */

import assert from 'node:assert/strict';

import { afterEach, expectTypeOf, it, vi } from 'vitest';

import { identityTarget } from '@opencrane/tools-credentials-bearer';
import { privateChatHistory } from '@opencrane/models-requests-fixture/admission';
import type { KeyCheckReference } from '@opencrane/tools-credentials-verification/check.types';

import { personalKeyApproval } from '../src/personal-key.ts';
import { accountReview } from './personal-key-history.ts';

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
    { authorityHead: 999 },
    { registrationSequence: 999 },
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

/** Refuse even if the projection still permits the account after a revoke. */
async function revoked()
{
  const fixture = await accountReview();
  const permit = await fixture.approve(fixture.reference);
  await fixture.revoke();
  await assert.rejects(permit.confirm());
}
it('checks the latest saved grant after DNS', revoked);

/** A new grant can authorise the next request but cannot revive a pending one. */
async function restoredGrant()
{
  const fixture = await accountReview();
  const permit = await fixture.approve(fixture.reference);
  await fixture.revoke();
  await fixture.grant();
  await assert.rejects(permit.confirm(), /Authority changed/);
  const next = await fixture.approve(fixture.reference);
  await next.confirm();
}
it('rejects a revoke followed by the same grant during DNS', restoredGrant);

/** Rejoining a team after removal cannot restore an earlier permission. */
async function restoredTeam()
{
  const fixture = await accountReview(true);
  const permit = await fixture.approve(fixture.reference);
  await fixture.rejoin();
  await assert.rejects(permit.confirm(), /Authority changed/);
  const next = await fixture.approve(fixture.reference);
  await next.confirm();
}
it('pins the membership of the team that granted access', restoredTeam);

/** Returning to the same role cannot revive the pending review. */
async function restoredRole()
{
  const fixture = await accountReview();
  const permit = await fixture.approve(fixture.reference);
  await fixture.restoreRole();
  await assert.rejects(permit.confirm(), /Authority changed/);
  const next = await fixture.approve(fixture.reference);
  await next.confirm();
}
it('pins the role used at the first permission check', restoredRole);

/** Require the original reviewed publication even after publishing the same tool again. */
async function restoredConfiguration()
{
  const fixture = await accountReview();
  const permit = await fixture.approve(fixture.reference);
  const sequence = await fixture.republish();
  await assert.rejects(permit.confirm());
  await assert.rejects(fixture.approve(fixture.reference));
  const current = { ...fixture.reference, sequence };
  const next = await fixture.approve(current);
  await next.confirm();
}
it('rejects a changed then restored publication at another sequence', restoredConfiguration);

/** Check that the release neither watches the whole log nor accepts another connection. */
async function unchangedEvidence()
{
  const fixture = await accountReview();
  const another = { ...fixture.reference, connectionId: 'different' };
  await assert.rejects(fixture.approve(another));
  const permit = await fixture.approve(fixture.reference);
  assert.equal(permit.toolName, 'identity');
  assert.equal(permit.locator, 'https://mcp.example.test/identity');
  const digest = 'e1984530fdb35996d8fa3ef2b202a6ff7afde1e7e411e0fc2c2c99e87c87bf0d';
  assert.equal(permit.catalogueRevision, digest);
  await fixture.unrelated();
  await permit.confirm();
}
it('preserves the reviewed connection and ignores unrelated activity', unchangedEvidence);

/** An unchanged publication can still expire between the two checks. */
async function expiredCatalogue()
{
  const fixture = await accountReview();
  const permit = await fixture.approve(fixture.reference);
  const time = vi.spyOn(Date, 'now');
  time.mockReturnValue(fixture.expiry.getTime());
  await assert.rejects(permit.confirm(), /Identity check unavailable/);
}
it('withholds permission at the exact expiry time', expiredCatalogue);

/** Let the projection answer only after the existing two-second check has expired. */
async function finalDeadline()
{
  const fixture = await accountReview();
  const permit = await fixture.approve(fixture.reference);
  const time = vi.spyOn(fixture.store.clock, 'now');
  const permissionGranted = 'ok';
  const granted = { status: permissionGranted, allowed: true } as const;
  function lateReply()
  {
    time.mockReturnValue(performance.now() + 2_000);
    return Promise.resolve(granted);
  }
  fixture.permissions.mockImplementationOnce(lateReply);
  await assert.rejects(permit.confirm(), /Authority snapshot expired/);
}
it('keeps the final authority deadline while waiting for permission', finalDeadline);

/** Confirm the review with a separate read of the same saved configuration. */
async function boundReview()
{
  const fixture = await accountReview();
  const { reference, store } = fixture;
  const permit = await fixture.approve(reference);
  const saved = await identityTarget(store, reference);
  assert.equal(permit.reviewDigest, saved.reviewDigest);
  const other = { ...reference, memberId: 'bob' };
  const second = await identityTarget(store, other);
  assert.notEqual(second.reviewDigest, saved.reviewDigest);

  const sequence = await fixture.republish();
  const current = { ...reference, sequence };
  const replacement = await identityTarget(store, current);
  assert.equal(replacement.locator, saved.locator);
  assert.equal(replacement.toolName, saved.toolName);
  assert.notEqual(replacement.reviewDigest, saved.reviewDigest);
  await assert.rejects(identityTarget(store, reference));
}
it('binds the review digest to both the member and the exact publication', boundReview);

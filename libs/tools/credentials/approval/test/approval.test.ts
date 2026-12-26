/** @file Pin the one-exchange approval messages independently of Gateway and Approver. */

import assert from 'node:assert/strict';

import { it } from 'vitest';

import {
  approvalConfirmation, approvalReceipt, approvalRequest, approvalReview,
} from '../src/approval.ts';

const request = '37874fc9-4475-4c24-be9a-5ca499b57205';
const challenge = '94dfadc0-e019-43d9-bcf6-810a9c78b5bc';
const digest = 'a'.repeat(64);
const reference = [request, 'silo', 'member', 'server', 'connection', 5];

/** Distinguish all four messages by the values each step actually needs. */
function checksOrder()
{
  const review = [request, challenge, digest];
  const confirmation = [challenge];
  const receipt = [request, challenge];
  assert.deepEqual(approvalRequest.parse(reference), reference);
  assert.deepEqual(approvalReview.parse(review), review);
  assert.deepEqual(approvalConfirmation.parse(confirmation), confirmation);
  assert.deepEqual(approvalReceipt.parse(receipt), receipt);

  const wrongReview = approvalReview.safeParse(receipt);
  const wrongReceipt = approvalReceipt.safeParse(confirmation);
  const wrongConfirmation = approvalConfirmation.safeParse(review);
  assert.equal(wrongReview.success, false);
  assert.equal(wrongReceipt.success, false);
  assert.equal(wrongConfirmation.success, false);
}
it('distinguishes a review, a confirmation and a final receipt', checksOrder);

/** Reject additional inputs, including strings shaped like an address or credential. */
function rejectsExtraData()
{
  const destination = 'https://not-registered.example';
  const candidate = 'synthetic-example';
  for (const extra of [destination, candidate])
  {
    const attempted = [...reference, extra];
    const extended = approvalRequest.safeParse(attempted);
    const replaced = approvalReview.safeParse([request, challenge, extra]);
    const appended = approvalReceipt.safeParse([request, challenge, extra]);
    assert.equal(extended.success, false);
    assert.equal(replaced.success, false);
    assert.equal(appended.success, false);
  }
}
it('does not accept a credential or a destination in an approval message', rejectsExtraData);

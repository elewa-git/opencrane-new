import { expect, it } from 'vitest';
import {
  childRequestStatusSchema, childReviewInputSchema, childReviewResponseSchema,
  staleChildReviewSchema,
} from '../src/index.ts';

const review = {
  requestId: 'request', sourceMessageId: 'source', assistantId: 'assistant',
  participantIds: ['member', 'colleague'], allowanceBoundCents: 740,
  payingGroupId: 'payer', review: 'signed-review', expiresAt: 1_802_400_000_000,
};

/** Accept the fields returned by Server after a member checks a child request. */
function checksReviewedFields()
{
  expect(childReviewResponseSchema.parse(review)).toEqual(review);
  const { allowanceBoundCents, payingGroupId, review: signed, expiresAt, ...input } = review;
  expect(childReviewInputSchema.parse(input).allowanceBoundCents).toBe(1000);
  const incomplete = { ...input, payingGroupId, review: signed, expiresAt };
  expect(childReviewResponseSchema.safeParse(incomplete).success).toBe(false);
  expect(childReviewResponseSchema.parse(review).allowanceBoundCents).toBe(allowanceBoundCents);
}
it('requires an explicit allowance in replies even when a request has a default', checksReviewedFields);

/** Reject malformed or unexpected fields before offering confirmation. */
function rejectsMalformedReview(patch: Partial<typeof review>)
{
  const result = childReviewResponseSchema.safeParse({ ...review, ...patch });
  expect(result.success).toBe(false);
}
it.each([
  { sourceMessageId: '' },
  { assistantId: '' },
  { payingGroupId: ' ' },
  { participantIds: [] },
  { participantIds: Array<string>(98).fill('person') },
  { review: '' },
  { allowanceBoundCents: 0 },
  { allowanceBoundCents: 10.5 },
  { allowanceBoundCents: 1001 },
  { expiresAt: 1.5 },
])('rejects an invalid child review field %j', rejectsMalformedReview);

/** Never substitute a start acknowledgement or a conflict for a complete review. */
function separatesChildReplies()
{
  const started = { state: 'queued', requestId: review.requestId };
  expect(childRequestStatusSchema.parse(started)).toEqual(started);
  expect(childReviewResponseSchema.safeParse(started).success).toBe(false);
  const stale = { status: 'review_stale' };
  expect(staleChildReviewSchema.parse({ ...stale, extra: true })).toEqual(stale);
  expect(staleChildReviewSchema.safeParse({ status: 'conflict' }).success).toBe(false);
}
it('distinguishes a stale review from an unrelated conflict', separatesChildReplies);

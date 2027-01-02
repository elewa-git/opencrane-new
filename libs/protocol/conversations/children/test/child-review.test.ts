import { assert, it } from 'vitest';
import {
  childRequestStatusSchema, childReviewInputSchema, childReviewResponseSchema,
  childStartInputSchema, staleChildReviewSchema,
} from '../src/child-requests.ts';

// These examples describe the replies received by installed clients.
const wire = {
  queued: 'queued',
  failed: 'failed',
  hidden: 'unknown',
  stale: 'review_stale',
  changed: 'conflict',
  create: 'create',
  accessRefused: 'access_refused',
} as const;
const review = {
  requestId: 'request', sourceMessageId: 'source', assistantId: 'assistant',
  participantIds: ['member', 'colleague'], allowanceBoundCents: 740,
  payingGroupId: 'payer', review: 'signed-review', expiresAt: 1_802_400_000_000,
};

/** Accept the fields returned by Server after a member checks a child request. */
function checksReviewedFields(): void
{
  const parsed = childReviewResponseSchema.parse(review);
  assert.deepEqual(parsed, review);
  const { allowanceBoundCents, payingGroupId, review: signed, expiresAt, ...input } = review;
  const request = childReviewInputSchema.parse(input);
  assert.equal(request.allowanceBoundCents, 1_000);
  const incomplete = { ...input, payingGroupId, review: signed, expiresAt };
  assert.isFalse(childReviewResponseSchema.safeParse(incomplete).success);
  assert.equal(parsed.allowanceBoundCents, allowanceBoundCents);
}
it('requires an explicit allowance in replies even when a request has a default',
  checksReviewedFields);

/** Reject malformed or unexpected fields before offering confirmation. */
function rejectsMalformedReview(patch: Partial<typeof review>): void
{
  const result = childReviewResponseSchema.safeParse({ ...review, ...patch });
  assert.isFalse(result.success);
}

const oversizedAudience = Array<string>(98);
oversizedAudience.fill('person');

it.each([
  { sourceMessageId: '' },
  { assistantId: '' },
  { payingGroupId: ' ' },
  { participantIds: [] },
  { participantIds: oversizedAudience },
  { review: '' },
  { allowanceBoundCents: 0 },
  { allowanceBoundCents: 10.5 },
  { allowanceBoundCents: 1001 },
  { expiresAt: 1.5 },
])('rejects an invalid child review field %j', rejectsMalformedReview);

/** Never substitute a start acknowledgement or a conflict for a complete review. */
function separatesChildReplies(): void
{
  const started = { state: wire.queued, requestId: review.requestId };
  assert.deepEqual(childRequestStatusSchema.parse(started), started);
  assert.isFalse(childReviewResponseSchema.safeParse(started).success);
  const stale = { status: wire.stale };
  assert.deepEqual(staleChildReviewSchema.parse({ ...stale, extra: true }), stale);
  const unrelated = { status: wire.changed };
  assert.isFalse(staleChildReviewSchema.safeParse(unrelated).success);
}
it('distinguishes a stale review from an unrelated conflict', separatesChildReplies);

/** An invisible request must reveal neither its id nor a conversation the caller cannot see. */
function checksRequestVisibility(): void
{
  const hidden = { state: wire.hidden };
  const queued = {
    state: wire.queued, requestId: review.requestId, childConversationId: 'side',
  };
  const failed = {
    state: wire.failed, requestId: review.requestId, failureEventId: 'failure',
    stage: wire.create, reason: wire.accessRefused, attempt: 1,
  };
  assert.deepEqual(childRequestStatusSchema.parse(hidden), hidden);
  assert.deepEqual(childRequestStatusSchema.parse(queued), queued);
  assert.deepEqual(childRequestStatusSchema.parse(failed), failed);
  const leakedRequest = { ...hidden, requestId: review.requestId };
  const leakedConversation = { ...hidden, childConversationId: 'side' };
  assert.isFalse(childRequestStatusSchema.safeParse(leakedRequest).success);
  assert.isFalse(childRequestStatusSchema.safeParse(leakedConversation).success);
  assert.isFalse(childRequestStatusSchema.safeParse({ state: wire.queued }).success);
  assert.isFalse(childRequestStatusSchema.safeParse({ state: wire.failed }).success);
}
it('only includes request details for visible queued and failed starts', checksRequestVisibility);

/** Keep the saved audience limit and the review text limit independent of the implementation. */
function checkReviewLimits(): void
{
  const participantIds: string[] = [];
  for (let index = 0; index < 97; index += 1)
    participantIds.push('person-' + index);
  const audience = { ...review, participantIds };
  const signed = 's'.repeat(128_000);
  const longest = { ...audience, review: signed };
  assert.deepEqual(childReviewResponseSchema.parse(longest), longest);
  const extended = { ...longest, review: signed + 's' };
  assert.isFalse(childReviewResponseSchema.safeParse(extended).success);
  const request = { requestId: review.requestId, sourceMessageId: review.sourceMessageId };
  const start = { ...request, review: signed };
  assert.deepEqual(childStartInputSchema.parse(start), start);
  const tooLong = { ...request, review: extended.review };
  assert.isFalse(childStartInputSchema.safeParse(tooLong).success);
}

it('accepts 97 participants and at most 128,000 review characters', checkReviewLimits);

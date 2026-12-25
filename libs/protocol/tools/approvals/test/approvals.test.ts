/** @file Pin the approval messages that a browser can receive or send. */

import { assert, it } from 'vitest';
import { ApprovalSettlement } from '@opencrane/protocol-tools-call-status/frames';
import {
  approvalCardsSchema, approvalDecisionSchema, approvalDecisionReceiptSchema, approvalPageSchema,
  approvalStepUpRequired,
} from '../src/approvals.ts';

// Keep the original wire spellings independent of the production validators.
const expectedStates = {
  requested: 'requested',
  approved: 'approved',
  denied: 'denied',
  expired: 'expired',
  cancelled: 'cancelled',
  outcome_unknown: 'outcome_unknown',
} as const;
const expectedChoices = { approved: 'approved', rejected: 'rejected', retry: 'retry' } as const;

const orderUpdateLabel = 'Update order';
const card = {
  approvalId: 'approval', conversationId: 'conversation', requesterId: 'alice',
  expiresAt: '2026-10-12T10:15:00.000Z', state: expectedStates.requested,
  stepUp: false, canDecide: true,
  review: { action: orderUpdateLabel, tool: 'write', target: 'order', data: 'note',
    destination: 'Orders', account: 'No account', consequence: 'The note changes.' },
};
const dateFields = ['requestedAt', 'decidedAt', 'usedAt', 'endedAt'] as const;
const invalidDates = [
  '2026-10-12T12:01:00+02:00', '2026-10-12T10:01:00',
  '2026-02-30T10:01:00Z', 'not a date', '', 42, null,
];

/** Distinguish an absent reply from one the gateway actually saw. */
function checksToolReplyEvidence()
{
  for (const toolReplied of [true, false])
  {
    const saved = { ...card, state: expectedStates.outcome_unknown, toolReplied };
    assert.deepEqual(approvalCardsSchema.parse([saved]), [saved]);
  }
  const invalid = { ...card, toolReplied: 'true' };
  assert.isFalse(approvalCardsSchema.safeParse([invalid]).success);
}
it('accepts only a boolean for the saved tool reply evidence', checksToolReplyEvidence);

/** Require a UTC instant whenever the event supplies a date. */
function checksSavedDate(field: typeof dateFields[number])
{
  const valid = { ...card, [field]: '2026-10-12T10:01:00.000Z' };
  assert.isTrue(approvalCardsSchema.safeParse([valid]).success);
  for (const value of invalidDates)
  {
    const invalid = { ...card, [field]: value };
    const reply = approvalCardsSchema.safeParse([invalid]);
    assert.isFalse(reply.success, String(value));
  }
}
it.each(dateFields)('requires a valid UTC instant for %s', checksSavedDate);

/** Only a recorded permit and its use time can identify an attempt. */
function checksPermitUses()
{
  assert.isTrue(approvalCardsSchema.safeParse([card]).success);
  const use = { permitId: 'permit', usedAt: '2026-10-12T10:01:00.000Z' };
  const valid = { ...card, uses: [use] };
  assert.isTrue(approvalCardsSchema.safeParse([valid]).success);
  const unexpectedResult = 'success';
  const invalidUses = [
    { permitId: 'permit' }, { usedAt: use.usedAt },
    { ...use, permitId: 42 }, { ...use, outcome: unexpectedResult }, null,
  ];
  for (const usedAt of invalidDates)
  {
    const invalid = { ...card, uses: [{ ...use, usedAt }] };
    assert.isFalse(approvalCardsSchema.safeParse([invalid]).success);
  }
  for (const invalidUse of invalidUses)
  {
    const invalid = { ...card, uses: [invalidUse] };
    assert.isFalse(approvalCardsSchema.safeParse([invalid]).success);
  }
  const notAList = { ...card, uses: use };
  assert.isFalse(approvalCardsSchema.safeParse([notAList]).success);
}
it('requires each permit use to contain only its id and a valid UTC instant', checksPermitUses);

/** Keep arbitrary private details out of a cancellation message. */
function checksTakeoverCancellation()
{
  const takeover = 'takeover';
  const privateTakeoverDetails = 'takeover private details';
  const cancelled = { ...card, state: expectedStates.cancelled, cancelReason: takeover,
    endedAt: '2026-10-23T12:00:00.000Z' };
  assert.isTrue(approvalCardsSchema.safeParse([cancelled]).success);
  const unsafe = { ...cancelled, cancelReason: privateTakeoverDetails };
  assert.isFalse(approvalCardsSchema.safeParse([unsafe]).success);
}
it('accepts only the fixed takeover cancellation cause', checksTakeoverCancellation);

const approvalId = 'a'.repeat(64);

/** Keep the original digest and the three actions accepted by Server. */
function decisionsUseTheReviewedRequest()
{
  for (const decision of Object.values(expectedChoices))
  {
    const command = { approvalId, decision };
    assert.deepEqual(approvalDecisionSchema.parse(command), command);
  }

  const lastingChoice = 'allow';
  const unrelated = { approvalId, decision: lastingChoice };
  const incomplete = { approvalId: 'a', decision: expectedChoices.approved };
  const extra = { approvalId, decision: expectedChoices.approved, requesterId: 'another' };
  assert.isFalse(approvalDecisionSchema.safeParse(unrelated).success);
  assert.isFalse(approvalDecisionSchema.safeParse(incomplete).success);
  assert.isFalse(approvalDecisionSchema.safeParse(extra).success);
}

/** Keep a missing token or a partial card out of the next decision. */
function pagesRequireCardsAndToken()
{
  const cards = { cards: [] };
  const page = { ...cards, csrf: 'token' };
  const partialCard = { approvalId };
  const malformed = { ...page, cards: [partialCard] };
  assert.deepEqual(approvalPageSchema.parse(page), page);
  assert.isFalse(approvalPageSchema.safeParse(cards).success);
  assert.isFalse(approvalPageSchema.safeParse(malformed).success);
}

/** A single decision has no saved permission sequence. */
function decisionsRequireConfirmation()
{
  const saved = 'appended';
  const confirmation = { status: saved };
  const refused = 'conflict';
  const conflict = { status: refused };
  const missing = {};
  assert.deepEqual(approvalDecisionReceiptSchema.parse(confirmation), confirmation);
  assert.isFalse(approvalDecisionReceiptSchema.safeParse(conflict).success);
  assert.isFalse(approvalDecisionReceiptSchema.safeParse(missing).success);
}

it('accepts only a reviewed approval id and a supported decision', decisionsUseTheReviewedRequest);
it('checks the whole page before sharing its cards or token', pagesRequireCardsAndToken);
it('requires an append confirmation for a decision', decisionsRequireConfirmation);

/** Keep the labels read by Web and Server aligned with the original message values. */
function checksCardAndDecisionNames()
{
  const states = approvalCardsSchema.element.shape.state;
  const choices = approvalDecisionSchema.shape.decision;
  assert.deepEqual(states.enum, expectedStates);
  assert.deepEqual(choices.enum, expectedChoices);
  const signIn = 'step_up_required';
  assert.equal(approvalStepUpRequired, signIn);
  const retryAsOutcome = states.safeParse(expectedChoices.retry);
  const refusalAsCommand = choices.safeParse(expectedStates.denied);
  assert.isFalse(retryAsOutcome.success);
  assert.isFalse(refusalAsCommand.success);
}

it('keeps saved card states separate from decisions and retries', checksCardAndDecisionNames);

/** Keep the retry wake separate from final answers displayed to the member. */
function settledMessages()
{
  const expected = {
    Approved: 'approved', Denied: 'denied', Expired: 'expired',
    Cancelled: 'cancelled', OutcomeUnknown: 'outcome_unknown', Retry: 'retry',
  };
  assert.deepEqual(ApprovalSettlement, expected);
}

it('keeps wire answers and the retry wake separate from an unanswered request', settledMessages);

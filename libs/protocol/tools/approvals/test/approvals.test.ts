import { expect, it } from 'vitest';
import {
  approvalCardsSchema, approvalDecisionSchema, approvalDecisionReceiptSchema, approvalPageSchema,
} from '../src/approvals.ts';

const card = {
  approvalId: 'approval', conversationId: 'conversation', requesterId: 'alice',
  expiresAt: '2026-10-12T10:15:00.000Z', state: 'requested',
  stepUp: false, canDecide: true,
  review: { action: 'Update order', tool: 'write', target: 'order', data: 'note',
    destination: 'Orders', account: 'No account', consequence: 'The note changes.' },
};
const dateFields = ['requestedAt', 'decidedAt', 'usedAt', 'endedAt'] as const;
const invalidDates = [
  '2026-10-12T12:01:00+02:00', '2026-10-12T10:01:00',
  '2026-02-30T10:01:00Z', 'not a date', '', 42, null,
];

function checksToolReplyEvidence() {
  for (const toolReplied of [true, false]) {
    const saved = { ...card, state: 'outcome_unknown', toolReplied };
    expect(approvalCardsSchema.parse([saved])).toEqual([saved]);
  }
  const invalid = { ...card, toolReplied: 'true' };
  expect(approvalCardsSchema.safeParse([invalid]).success).toBe(false);
}
it('accepts only a boolean for the saved tool reply evidence', checksToolReplyEvidence);

function checksSavedDate(field: typeof dateFields[number]) {
  const valid = { ...card, [field]: '2026-10-12T10:01:00.000Z' };
  expect(approvalCardsSchema.safeParse([valid]).success).toBe(true);
  for (const value of invalidDates) {
    const invalid = { ...card, [field]: value };
    expect(approvalCardsSchema.safeParse([invalid]).success, String(value)).toBe(false);
  }
}
it.each(dateFields)('requires a valid UTC instant for %s', checksSavedDate);

function checksPermitUses() {
  expect(approvalCardsSchema.safeParse([card]).success).toBe(true);
  const use = { permitId: 'permit', usedAt: '2026-10-12T10:01:00.000Z' };
  const valid = { ...card, uses: [use] };
  expect(approvalCardsSchema.safeParse([valid]).success).toBe(true);
  const invalidUses = [
    { permitId: 'permit' }, { usedAt: use.usedAt },
    { ...use, permitId: 42 }, { ...use, outcome: 'success' }, null,
  ];
  for (const usedAt of invalidDates) {
    const invalid = { ...card, uses: [{ ...use, usedAt }] };
    expect(approvalCardsSchema.safeParse([invalid]).success).toBe(false);
  }
  for (const invalidUse of invalidUses) {
    const invalid = { ...card, uses: [invalidUse] };
    expect(approvalCardsSchema.safeParse([invalid]).success).toBe(false);
  }
  const notAList = { ...card, uses: use };
  expect(approvalCardsSchema.safeParse([notAList]).success).toBe(false);
}
it('requires each permit use to contain only its id and a valid UTC instant', checksPermitUses);

function checksTakeoverCancellation() {
  const cancelled = { ...card, state: 'cancelled', cancelReason: 'takeover',
    endedAt: '2026-10-23T12:00:00.000Z' };
  expect(approvalCardsSchema.safeParse([cancelled]).success).toBe(true);
  const unsafe = { ...cancelled, cancelReason: 'takeover private details' };
  expect(approvalCardsSchema.safeParse([unsafe]).success).toBe(false);
}
it('accepts only the fixed takeover cancellation cause', checksTakeoverCancellation);

const approvalId = 'a'.repeat(64);

/** Keep the original digest and the three actions accepted by Server. */
function decisionsUseTheReviewedRequest()
{
  for (const decision of ['approved', 'rejected', 'retry'])
  {
    const command = { approvalId, decision };
    expect(approvalDecisionSchema.parse(command)).toEqual(command);
  }

  const unrelated = { approvalId, decision: 'allow' };
  const incomplete = { approvalId: 'a', decision: 'approved' };
  const extra = { approvalId, decision: 'approved', requesterId: 'another' };
  expect(approvalDecisionSchema.safeParse(unrelated).success).toBe(false);
  expect(approvalDecisionSchema.safeParse(incomplete).success).toBe(false);
  expect(approvalDecisionSchema.safeParse(extra).success).toBe(false);
}

/** Keep a missing token or a partial card out of the next decision. */
function pagesRequireCardsAndToken()
{
  const cards = { cards: [] };
  const page = { ...cards, csrf: 'token' };
  const partialCard = { approvalId };
  const malformed = { ...page, cards: [partialCard] };
  expect(approvalPageSchema.parse(page)).toEqual(page);
  expect(approvalPageSchema.safeParse(cards).success).toBe(false);
  expect(approvalPageSchema.safeParse(malformed).success).toBe(false);
}

/** A single decision has no saved permission sequence. */
function decisionsRequireConfirmation()
{
  const confirmation = { status: 'appended' };
  const conflict = { status: 'conflict' };
  const missing = {};
  expect(approvalDecisionReceiptSchema.parse(confirmation)).toEqual(confirmation);
  expect(approvalDecisionReceiptSchema.safeParse(conflict).success).toBe(false);
  expect(approvalDecisionReceiptSchema.safeParse(missing).success).toBe(false);
}

it('accepts only a reviewed approval id and a supported decision', decisionsUseTheReviewedRequest);
it('checks the whole page before sharing its cards or token', pagesRequireCardsAndToken);
it('requires an append confirmation for a decision', decisionsRequireConfirmation);

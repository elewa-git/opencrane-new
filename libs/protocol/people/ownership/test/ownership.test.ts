import { expect, it } from 'vitest';
import { ownershipChangeSchema } from '../src/ownership.ts';

const receipt = {
  status: 'appended', changeId: 'event-one', commandId: 'owner-request', sequence: 8,
  recordedAt: '2026-10-06T10:50:00.000Z', actorId: 'first-owner',
};
const transfer = {
  ...receipt, type: 'ownership.transferred',
  data: { memberId: 'next-owner', transferredBy: 'first-owner' },
};
const stepDown = {
  ...receipt, type: 'ownership.stepped_down', data: { memberId: 'first-owner' },
};

function checkHistoricalReceipts()
{
  expect(ownershipChangeSchema.parse(transfer)).toEqual(transfer);
  expect(ownershipChangeSchema.parse(stepDown)).toEqual(stepDown);
}
it('reads the original transfer and step-down receipts', checkHistoricalReceipts);

function checkConfirmationProgress()
{
  const pending = {
    ...transfer,
    data: { ...transfer.data, awaitingConfirmation: true },
    projection: { content: 'applying', iam: 'current' },
  };
  expect(ownershipChangeSchema.parse(pending)).toEqual(pending);
}
it('keeps an appointment awaiting confirmation distinct from permission progress',
  checkConfirmationProgress);

function rejectMismatchedTransfer()
{
  const wrong = { ...transfer, data: stepDown.data };
  expect(ownershipChangeSchema.safeParse(wrong).success).toBe(false);
}
it('rejects a transfer that omits who made it', rejectMismatchedTransfer);

function rejectMismatchedStepDown()
{
  const wrong = { ...stepDown, data: transfer.data };
  expect(ownershipChangeSchema.safeParse(wrong).success).toBe(false);
}
it('rejects a step-down carrying a transfer', rejectMismatchedStepDown);

function rejectMissingMember()
{
  const wrong = { ...stepDown, data: {} };
  expect(ownershipChangeSchema.safeParse(wrong).success).toBe(false);
}
it('rejects a step-down without the affected member', rejectMissingMember);

function rejectInvalidConfirmation()
{
  const wrong = { ...transfer, data: { ...transfer.data, awaitingConfirmation: false } };
  expect(ownershipChangeSchema.safeParse(wrong).success).toBe(false);
}
it('rejects a confirmation flag the event cannot contain', rejectInvalidConfirmation);

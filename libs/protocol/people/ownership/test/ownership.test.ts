import { assert, it } from 'vitest';
import {
  ownershipChangeSchema, ownershipCommandSchema, ownershipResponseSchema,
} from '../src/ownership.ts';

// These wire examples stay independent of the production choices.
const example = {
  Appoint: 'transfer',
  Leave: 'step_down',
  Owner: 'owner',
  Admin: 'admin',
  Current: 'current',
  Applying: 'applying',
  Recorded: 'appended',
  Transferred: 'ownership.transferred',
  SteppedDown: 'ownership.stepped_down',
} as const;

const receipt = {
  status: example.Recorded, changeId: 'event-one', commandId: 'owner-request', sequence: 8,
  recordedAt: '2026-10-06T10:50:00.000Z', actorId: 'first-owner',
};
const transfer = {
  ...receipt, type: example.Transferred,
  data: { memberId: 'next-owner', transferredBy: 'first-owner' },
};
const stepDown = {
  ...receipt, type: example.SteppedDown, data: { memberId: 'first-owner' },
};

function checkHistoricalReceipts()
{
  const appointment = ownershipChangeSchema.parse(transfer);
  const departure = ownershipChangeSchema.parse(stepDown);
  assert.deepStrictEqual(appointment, transfer);
  assert.deepStrictEqual(departure, stepDown);
}
it('reads the original transfer and step-down receipts', checkHistoricalReceipts);

function checkConfirmationProgress()
{
  const pending = {
    ...transfer,
    data: { ...transfer.data, awaitingConfirmation: true },
    projection: { content: example.Applying, iam: example.Current },
  } as const;
  const appointment = ownershipChangeSchema.parse(pending);
  assert.deepStrictEqual(appointment, pending);
}
it('keeps an appointment awaiting confirmation distinct from permission progress',
  checkConfirmationProgress);

function rejectMismatchedTransfer()
{
  const wrong = { ...transfer, data: stepDown.data };
  const result = ownershipChangeSchema.safeParse(wrong);
  assert.isFalse(result.success);
}
it('rejects a transfer that omits who made it', rejectMismatchedTransfer);

function rejectMismatchedStepDown()
{
  const wrong = { ...stepDown, data: transfer.data };
  const result = ownershipChangeSchema.safeParse(wrong);
  assert.isFalse(result.success);
}
it('rejects a step-down carrying a transfer', rejectMismatchedStepDown);

function rejectMissingMember()
{
  const wrong = { ...stepDown, data: {} };
  const result = ownershipChangeSchema.safeParse(wrong);
  assert.isFalse(result.success);
}
it('rejects a step-down without the affected member', rejectMissingMember);

function rejectInvalidConfirmation()
{
  const wrong = { ...transfer, data: { ...transfer.data, awaitingConfirmation: false } };
  const result = ownershipChangeSchema.safeParse(wrong);
  assert.isFalse(result.success);
}
it('rejects a confirmation flag the event cannot contain', rejectInvalidConfirmation);

/** Keep the same position rules for the list, submitted changes and saved receipts. */
function checksPositions()
{
  const memberId = 'first-owner';
  const owner = { memberId, displayName: 'First', role: example.Owner };
  const viewer = { memberId, role: example.Admin };
  const list = { owners: [owner], status: example.Current, ready: true, viewer };
  const change = { action: example.Leave, commandId: receipt.commandId };
  for (const sequence of [0, 1, Number.MAX_SAFE_INTEGER])
  {
    const response = ownershipResponseSchema.safeParse({ ...list, sequence });
    const command = ownershipCommandSchema.safeParse({ ...change, expectedSequence: sequence });
    const saved = ownershipChangeSchema.safeParse({ ...transfer, sequence });
    assert.isTrue(response.success);
    assert.isTrue(command.success);
    assert.isTrue(saved.success);
  }
  for (const sequence of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1])
  {
    const response = ownershipResponseSchema.safeParse({ ...list, sequence });
    const command = ownershipCommandSchema.safeParse({ ...change, expectedSequence: sequence });
    const saved = ownershipChangeSchema.safeParse({ ...transfer, sequence });
    assert.isFalse(response.success);
    assert.isFalse(command.success);
    assert.isFalse(saved.success);
  }
}

it('accepts zero and rejects invalid owner list, command and receipt positions', checksPositions);

/** Require a successor only for an appointment, and reject unsupported command fields. */
function checksCommandFields()
{
  const request = { commandId: receipt.commandId, expectedSequence: 0 };
  const appoint = { ...request, action: example.Appoint };
  const leave = { ...request, action: example.Leave };
  const successorId = 'next-owner';
  const complete = ownershipCommandSchema.safeParse({ ...appoint, successorId });
  assert.isTrue(complete.success);
  const invalid = [appoint, { ...appoint, successorId, extra: true }, { ...leave, successorId }];
  for (const command of invalid)
  {
    const result = ownershipCommandSchema.safeParse(command);
    assert.isFalse(result.success);
  }
}

it('keeps appointment fields out of a step-down', checksCommandFields);

/** Keep time zone offsets and reject an empty change identifier or partial progress. */
function checksReceiptFields()
{
  const saved = { ...stepDown, recordedAt: '2026-10-06T12:50:00.000+02:00' };
  const parsed = ownershipChangeSchema.safeParse(saved);
  assert.isTrue(parsed.success);
  const invalid = [
    { ...saved, changeId: '' },
    { ...saved, recordedAt: '2026-10-06T12:50:00' },
    { ...saved, projection: { iam: example.Current } },
  ];
  for (const change of invalid)
  {
    const result = ownershipChangeSchema.safeParse(change);
    assert.isFalse(result.success);
  }
}

it('retains the change identifier, time zone and projection requirements', checksReceiptFields);

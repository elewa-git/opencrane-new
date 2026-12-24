import { expect, it } from 'vitest';
import {
  memoryBusySchema,
  memoryCorrectionResultSchema,
  memoryForgetResultSchema,
  memorySaveResultSchema,
} from '../src/receipts.ts';

const target = { scopeId: 'scope', memoryId: 'fact', revision: 4 };
const acceptedAt = '2026-10-20T10:00:00Z';

/** A success marker by itself cannot confirm a write to a particular scope. */
function _saveReceipt()
{
  const saved = { ...target, outcome: 'saved', savedAt: acceptedAt };
  const partial = { outcome: 'saved' };
  const failed = { outcome: 'failed' };
  expect(memorySaveResultSchema.parse(saved)).toEqual(saved);
  expect(memorySaveResultSchema.safeParse(partial).success).toBe(false);
  expect(memorySaveResultSchema.parse(failed)).toEqual(failed);
}

/** A correction must identify the saved revision and its original acceptance time. */
function _correctionReceipt()
{
  const corrected = {
    ...target, operation: 'correct', outcome: 'accepted', acceptedAt, cleanupStatus: 'pending',
  };
  const invalid = { ...corrected, revision: 2.5 };
  const wrongStatus = { ...corrected, cleanupStatus: ['pending'] };
  expect(memoryCorrectionResultSchema.parse(corrected)).toEqual(corrected);
  expect(memoryCorrectionResultSchema.safeParse(invalid).success).toBe(false);
  expect(memoryCorrectionResultSchema.safeParse(wrongStatus).success).toBe(false);
  expect(memoryForgetResultSchema.safeParse(corrected).success).toBe(false);
}

/** A completed removal needs its time and confirmation that the text was hidden. */
function _forgetReceipt()
{
  const pending = {
    ...target, operation: 'forget', outcome: 'accepted', hidden: true, cleanupStatus: 'pending',
  };
  const incomplete = { ...pending, cleanupStatus: 'forgotten' };
  const forgotten = { ...incomplete, forgottenAt: acceptedAt };
  const visible = { ...forgotten, hidden: false };
  expect(memoryForgetResultSchema.parse(pending)).toEqual(pending);
  expect(memoryForgetResultSchema.parse(forgotten)).toEqual(forgotten);
  expect(memoryForgetResultSchema.safeParse(incomplete).success).toBe(false);
  expect(memoryForgetResultSchema.safeParse(visible).success).toBe(false);
  expect(memoryCorrectionResultSchema.safeParse(forgotten).success).toBe(false);
}

/** Only an explicit busy reply permits another send with the original id. */
function _retryResult()
{
  const busy = { status: 'unavailable', reason: 'memory_busy' };
  const failure = { ...busy, reason: 'memory_unavailable' };
  expect(memoryBusySchema.parse(busy)).toEqual(busy);
  expect(memoryBusySchema.safeParse(failure).success).toBe(false);
}

it('requires a scoped save receipt', _saveReceipt);
it('checks the revision, acceptance and cleanup for corrections', _correctionReceipt);
it('requires evidence that the fact is hidden before confirming removal', _forgetReceipt);
it('recognises a temporary busy reply separately from other outages', _retryResult);

/** @file Check how Web confirms an upload and reads a warning from a saved receipt. */
import { assert, expect, expectTypeOf, it } from 'vitest';
import { fileUploadedDataSchema } from '@opencrane/events-files';
import {
  appendReceiptSchema,
  exceedsUploadLimit,
  fileUploadReceiptSchema,
} from '@opencrane/protocol-record-receipts';

// These examples use the values already stored in receipts.
const appended = 'appended';
const infected = 'infected';
const outdated = 'outdated';

const saved = { status: appended, sequence: 7, fileId: 'saved-file' };

function checksRecordedFields()
{
  const fields = fileUploadReceiptSchema.shape;
  assert.strictEqual(fields.status, appendReceiptSchema.shape.status);
  assert.strictEqual(fields.sequence, appendReceiptSchema.shape.sequence);
  assert.strictEqual(fields.fileId, fileUploadedDataSchema.shape.fileId);
  assert.strictEqual(fields.scanWarning, fileUploadedDataSchema.shape.scanWarning);
  const input = { ...saved, extra: 'ignored' };
  const reply = fileUploadReceiptSchema.parse(input);
  const receipt = expect(reply);
  receipt.toStrictEqual(saved);
  const fileId = expectTypeOf(reply.fileId);
  fileId.toEqualTypeOf<string>();
  const scanWarning = expectTypeOf(reply.scanWarning);
  scanWarning.toEqualTypeOf<typeof outdated | undefined>();
  const warning = { ...saved, scanWarning: outdated };
  const warned = fileUploadReceiptSchema.parse(warning);
  const warnedReceipt = expect(warned);
  warnedReceipt.toStrictEqual(warning);
}

it('checks file and screenshot replies against the saved event fields', checksRecordedFields);

const invalid = [
  { status: appended, sequence: 1 },
  { status: appended, fileId: 'file' },
  { fileId: 'file', sequence: 1 },
  { ...saved, status: infected },
  { ...saved, sequence: 0 },
  { ...saved, sequence: 1.5 },
  { ...saved, sequence: Number.MAX_SAFE_INTEGER + 1 },
  { ...saved, fileId: 'not an id' },
  { ...saved, scanWarning: 'unverified' },
];

function refusesInvalidReceipt(reply: (typeof invalid)[number])
{
  const parsed = fileUploadReceiptSchema.safeParse(reply);
  assert.isFalse(parsed.success);
}

it.each(invalid)('refuses an invalid saved file receipt %j', refusesInvalidReceipt);

/** Check the inclusive boundary without taking the expected size from the contract. */
function uploadSizeBoundary()
{
  const atLimit = 20 * 1024 * 1024;
  const fits = exceedsUploadLimit(atLimit);
  const oversized = exceedsUploadLimit(atLimit + 1);
  assert.isFalse(fits);
  assert.isTrue(oversized);
}
it('allows exactly 20 MiB and refuses one byte more', uploadSizeBoundary);

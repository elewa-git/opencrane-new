import { expect, expectTypeOf, it } from 'vitest';
import { fileUploadedDataSchema } from '@opencrane/events/file-events';
import { appendReceiptSchema, fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';

const saved = { status: 'appended', sequence: 7, fileId: 'saved-file' };

function checksRecordedFields()
{
  const fields = fileUploadReceiptSchema.shape;
  expect(fields.status).toBe(appendReceiptSchema.shape.status);
  expect(fields.sequence).toBe(appendReceiptSchema.shape.sequence);
  expect(fields.fileId).toBe(fileUploadedDataSchema.shape.fileId);
  expect(fields.scanWarning).toBe(fileUploadedDataSchema.shape.scanWarning);
  const reply = fileUploadReceiptSchema.parse({ ...saved, extra: 'ignored' });
  expect(reply).toStrictEqual(saved);
  expectTypeOf(reply.fileId).toEqualTypeOf<string>();
  expectTypeOf(reply.scanWarning).toEqualTypeOf<'outdated' | undefined>();
  const warning = { ...saved, scanWarning: 'outdated' };
  expect(fileUploadReceiptSchema.parse(warning)).toStrictEqual(warning);
}

it('checks file and screenshot replies against the saved event fields', checksRecordedFields);

const invalid = [
  { status: 'appended', sequence: 1 },
  { status: 'appended', fileId: 'file' },
  { fileId: 'file', sequence: 1 },
  { ...saved, status: 'infected' },
  { ...saved, sequence: 0 },
  { ...saved, sequence: 1.5 },
  { ...saved, sequence: Number.MAX_SAFE_INTEGER + 1 },
  { ...saved, fileId: 'not an id' },
  { ...saved, scanWarning: 'unverified' },
];

function refusesInvalidReceipt(reply: (typeof invalid)[number])
{
  expect(fileUploadReceiptSchema.safeParse(reply).success).toBe(false);
}

it.each(invalid)('refuses an invalid saved file receipt %j', refusesInvalidReceipt);

import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { computerFrameSchema } from '@opencrane/conversations-frames';

const futureReceipt = 'future_receipt';
const privateReply = 'private_reply';
const malformed = [null, true, [], 4, 'receipt', {}, { type: null }, { type: 1 }];

/** Reject unlabelled input before any receipt handler sees it. */
function refusesMalformedFrame(candidate: typeof malformed[number])
{
  const result = computerFrameSchema.safeParse(candidate);
  assert.equal(result.success, false);
}

/** Route new kinds to their own validators without changing any of their fields. */
function keepsOriginalFrame()
{
  const frame = { type: futureReceipt, evidence: { entries: [1, 2] } };
  const received = computerFrameSchema.parse(frame);
  assert.equal(received, frame);
}

/** Keep every unexpected field visible to a strict operation, including a JSON prototype key. */
function preservesUnexpectedFields()
{
  const encoded = '{"type":"private_reply","text":"private","__proto__":{"extra":1}}';
  const received = computerFrameSchema.parse(JSON.parse(encoded));
  const fields = { type: z.literal(privateReply), text: z.string() };
  const operation = z.strictObject(fields);
  const hasUnexpectedKey = Object.hasOwn(received, '__proto__');
  const result = operation.safeParse(received);
  assert.equal(hasUnexpectedKey, true);
  assert.equal(result.success, false);
}

it.for(malformed)('refuses a malformed computer frame %#', refusesMalformedFrame);
it('keeps the complete computer frame for the operation', keepsOriginalFrame);
it('leaves extra fields visible to strict checks', preservesUnexpectedFields);

/** @file Sign the reference to the next page and refuse one that was changed or reused. */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { MemoryConflict } from './memory-conflict.logic.ts';

const whole = z.int();

/** Bind each page reference to the Memory reader that issued it. */
function cursorSignature(secret: string, encoded: string)
{
  const signature = createHmac('sha256', secret);
  signature.update(`memory-page:${encoded}`);
  return signature.digest();
}

/** Keep the original time and next offset when the member asks for another page. */
export function pageCursor(secret: string, binding: string, offset: number, asOf: Date)
{
  const payload = JSON.stringify([binding, offset, asOf.toISOString()]);
  const bytes = Buffer.from(payload);
  const encoded = bytes.toString('base64url');
  const signed = cursorSignature(secret, encoded);
  const signature = signed.toString('base64url');
  return `${encoded}.${signature}`;
}

/** Reject a page reference issued for a different request or changed since it was signed. */
export function readCursor(secret: string, binding: string, cursor?: string)
{
  if (cursor === undefined)
{
    return { offset: 0, asOf: new Date() };
  }
  try {
    const [encoded, signature, extra] = cursor.split('.');
    if (!encoded || !signature || extra !== undefined) {
      throw new MemoryConflict();
    }
    const expected = cursorSignature(secret, encoded);
    const supplied = Buffer.from(signature, 'base64url');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new MemoryConflict();
    }
    const decoded = Buffer.from(encoded, 'base64url');
    const schema = z.tuple([z.literal(binding), whole.nonnegative(), z.iso.datetime()]);
    const encodedPage = decoded.toString();
    const [, offset, savedTime] = schema.parse(JSON.parse(encodedPage));
    return { offset, asOf: new Date(savedTime) };
  } catch (cause) {
    if (cause instanceof Error)
      throw new MemoryConflict(undefined, { cause });
    throw new MemoryConflict();
  }
}

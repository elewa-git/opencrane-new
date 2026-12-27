/** @file Sign and check the saved position for the next page of a projected list. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { sha256HexOfJson } from '@opencrane/events-digest';

// Keep the original prefix so all four readers accept tokens issued before an upgrade.
const tokenPrefix = 'conversation-list:';
const signatureAlgorithm = 'sha256';
const tokenEncoding = 'base64url';
const separator = '.';
const integer = z.int();
const firstPosition = integer.nonnegative();
const secondPosition = integer.positive();

/** Tell the caller to reload when a page token is invalid or belongs to another list. */
export class ListChanged extends Error
{
}

/** Keep the original signature format across all list readers. */
function signature(secret: string, encoded: string)
{
  const hmac = createHmac(signatureAlgorithm, secret);
  hmac.update(`${tokenPrefix}${encoded}`);
  return hmac.digest();
}

/**
 * Continue a page after checking the token against the supplied list identity.
 * The caller must check access and supply the current identity on every request.
 */
export function listCursor(
  secret: string,
  identity: readonly (string | number | null)[],
  cursor?: string,
)
{
  const binding = sha256HexOfJson(identity);
  let before: [number, number] = [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  if (cursor !== undefined)
    before = readPosition(secret, binding, cursor);

  /** Sign the last position with the same list identity used for this request. */
  function next(position: [number, number])
  {
    const payload = JSON.stringify([binding, ...position]);
    const bytes = Buffer.from(payload);
    const encoded = bytes.toString(tokenEncoding);
    const signed = signature(secret, encoded);
    return `${encoded}${separator}${signed.toString(tokenEncoding)}`;
  }
  return { before, next };
}

/** Refuse altered tokens and tokens issued for a different list. */
function readPosition(secret: string, binding: string, cursor: string): [number, number]
{
  try {
    const [encoded, suppliedSignature, extra] = cursor.split(separator);
    if (!encoded || !suppliedSignature || extra !== undefined) {
      throw new ListChanged();
    }
    const expected = signature(secret, encoded);
    const supplied = Buffer.from(suppliedSignature, tokenEncoding);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new ListChanged();
    }
    const bytes = Buffer.from(encoded, tokenEncoding);
    const payload = bytes.toString();
    const schema = z.tuple([z.literal(binding), firstPosition, secondPosition]);
    const saved = schema.parse(JSON.parse(payload));
    return [saved[1], saved[2]];
  } catch {
    throw new ListChanged();
  }
}

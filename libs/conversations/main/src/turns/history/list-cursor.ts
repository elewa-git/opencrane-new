/** @file Bind each page of a conversation list to its original filters and revision. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { sha256HexOfJson } from '@opencrane/events-digest';

/** Tell the caller to reload when a page token is invalid or belongs to another list. */
export class ConversationListChanged extends Error
{
}

/** Stop pagination when the reader cannot verify a complete page. */
export class ConversationListIncomplete extends Error
{
}

/** Sort newest positions first and use the second position to break ties. */
export function newestListMatch(left: { position: [number, number] },
  right: { position: [number, number] })
{
  if (left.position[0] !== right.position[0])
    return right.position[0] - left.position[0];
  return right.position[1] - left.position[1];
}

/** Check the member’s section, search text and page size before reading a list. */
export const conversationListQuery = z.strictObject({
  section: z.enum(['recent', 'archived']).default('recent'),
  q: z.string().max(100).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(2000).optional(),
});

/** Bind each page token to the conversation list. */
function signature(secret: string, encoded: string)
{
  const hmac = createHmac('sha256', secret);
  hmac.update(`conversation-list:${encoded}`);
  return hmac.digest();
}

/** Continue a page only when the caller's list still matches the saved token. */
export function conversationListCursor(secret: string,
  identity: readonly (string | number | null)[], cursor?: string)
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
    const encoded = bytes.toString('base64url');
    const signed = signature(secret, encoded);
    return `${encoded}.${signed.toString('base64url')}`;
  }
  return { before, next };
}

/** Refuse altered tokens and tokens issued for a different list. */
function readPosition(secret: string, binding: string, cursor: string): [number, number]
{
  try {
    const [encoded, suppliedSignature, extra] = cursor.split('.');
    if (!encoded || !suppliedSignature || extra !== undefined) {
      throw new ConversationListChanged();
    }
    const expected = signature(secret, encoded);
    const supplied = Buffer.from(suppliedSignature, 'base64url');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new ConversationListChanged();
    }
    const bytes = Buffer.from(encoded, 'base64url');
    const payload = bytes.toString();
    const schema = z.tuple([z.literal(binding), z.int().nonnegative(), z.int().positive()]);
    const saved = schema.parse(JSON.parse(payload));
    return [saved[1], saved[2]];
  } catch {
    throw new ConversationListChanged();
  }
}

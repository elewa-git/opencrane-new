/**
 * @file Sign a review and check it when the member confirms.
 *
 * The browser holds the review in between. The signature stops anyone changing the text, audience
 * or expiry that the server approved.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';

import { bindingSchema } from './publication.validators.ts';
import type { Binding } from './publication.types.ts';

/** Keep these reviews distinct from other uses of the signing key. */
function signature(secret: string, encoded: string)
{
  const hmac = createHmac('sha256', secret);
  hmac.update(`child-publication:${encoded}`);
  return hmac.digest();
}

/** Bind the selected answer to its audience, reviewer and expiry. */
export function sign(secret: string, binding: Binding)
{
  const payload = Buffer.from(JSON.stringify(binding));
  const encoded = payload.toString('base64url');
  const signed = signature(secret, encoded);
  return `${encoded}.${signed.toString('base64url')}`;
}

/** Verify the signature before trusting any part of the review. */
export function verify(secret: string, review: string)
{
  try
  {
    const [encoded, supplied, extra] = review.split('.');
    if (!encoded || !supplied || extra !== undefined)
      throw new ChatRefused();
    const expected = signature(secret, encoded);
    const bytes = Buffer.from(supplied, 'base64url');
    if (bytes.length !== expected.length || !timingSafeEqual(bytes, expected))
    {
      throw new ChatRefused();
    }
    const payload = Buffer.from(encoded, 'base64url');
    const text = payload.toString();
    return bindingSchema.parse(JSON.parse(text));
  }
  catch
  {
    throw new ChatRefused();
  }
}

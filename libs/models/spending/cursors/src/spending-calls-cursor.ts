/** @file Resume call costs for the same payer, assistant and month. */

import { sha256HexOfJson } from '@opencrane/events/digest';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { parseSpendingPosition, spendingPositionSchema }
  from './spending-position.validator.ts';
import type { SpendingCallsQuery } from '@opencrane/protocol/spending';

/** Tell Server to ask for the first page again if this continuation is no longer valid. */
class SpendingRestart extends Error {}

/** Sign this page for its original report so another report cannot reuse it. */
function signature(secret: string, encoded: string) {
  const hmac = createHmac('sha256', secret);
  hmac.update(`spending-calls:${encoded}`);
  return hmac.digest();
}
/** Keep the saved position tied to this silo and the paying group, assistant and month. */
function continuation(secret: string, silo: string, query: SpendingCallsQuery) {
  const identity = [silo, query.payingGroupId ?? null, query.assistantId ?? null,
    query.month ?? null];
  const binding = sha256HexOfJson(identity);
  const schema = spendingPositionSchema(binding);
  let saved: ReturnType<typeof parseSpendingPosition> | undefined;
  if (query.continuation !== undefined) {
    try {
      const [encoded, supplied, extra] = query.continuation.split('.');
      if (!encoded || !supplied || extra !== undefined) throw new SpendingRestart();
      const expected = signature(secret, encoded);
      const actual = Buffer.from(supplied, 'base64url');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        throw new SpendingRestart();
      }
      const bytes = Buffer.from(encoded, 'base64url');
      saved = parseSpendingPosition(schema, bytes);
    } catch {
      throw new SpendingRestart();
    }
  }
  /** Include the projection generation so a rebuild invalidates older positions. */
  function next(generation: number, position: number) {
    const payload = [binding, generation, position];
    const bytes = Buffer.from(JSON.stringify(payload));
    const encoded = bytes.toString('base64url');
    const signed = signature(secret, encoded);
    const encodedSignature = signed.toString('base64url');
    return `${encoded}.${encodedSignature}`;
  }
  return { after: saved?.[2] ?? 0, generation: saved?.[1], next };
}

export { continuation, SpendingRestart };

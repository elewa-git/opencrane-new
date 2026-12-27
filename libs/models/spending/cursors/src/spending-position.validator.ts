/** @file Check the report and signature before resuming at a saved spending position. */

import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { sha256HexOfJson } from '@opencrane/events-digest';

/** Keep the existing signature prefix for each report so readers can resume saved pages. */
export const SpendingReport = {
  /** List calls by the date of their original reservation. */
  Calls: 'spending-calls:',
  /** List recorded changes to a charge in event order. */
  Effects: 'spending-effects:',
  /** Show the latest charge for each permit. */
  Current: 'spending-current-effects:',
} as const;

type Report = typeof SpendingReport[keyof typeof SpendingReport];
type RestartError = new (message?: string, options?: ErrorOptions) => Error;

/** Keep the report binding, generation and last position together across pages. */
export function spendingPositionSchema(binding: string)
{
  const generation = z.int();
  const position = z.int();
  return z.tuple([z.literal(binding), generation.nonnegative(), position.positive()]);
}

/** Validate the saved fields before a caller uses them to select the next page. */
export function parseSpendingPosition(
  schema: ReturnType<typeof spendingPositionSchema>,
  bytes: Buffer,
)
{
  const text = bytes.toString();
  return schema.parse(JSON.parse(text));
}

/** Sign this page for its original report so another report cannot reuse it. */
function signature(secret: string, report: Report, encoded: string)
{
  const hmac = createHmac('sha256', secret);
  hmac.update(report + encoded);
  return hmac.digest();
}

/** Validate the signature before decoding the saved fields. */
function checkedPage(secret: string, report: Report, value: string, Restart: RestartError)
{
  const [encoded, supplied, extra] = value.split('.');
  if (!encoded || !supplied || extra !== undefined)
    throw new Restart();
  const expected = signature(secret, report, encoded);
  const actual = Buffer.from(supplied, 'base64url');
  // Only the current charges report requires the exact unpadded spelling.
  if (report === SpendingReport.Current && actual.toString('base64url') !== supplied)
    throw new Restart();
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    throw new Restart();
  return Buffer.from(encoded, 'base64url');
}

/** Read the last position and sign the next one for the same silo and filters. */
export function reportPosition(
  secret: string,
  report: Report,
  identity: readonly (string | number | null)[],
  continuation: string | undefined,
  Restart: RestartError,
)
{
  const binding = sha256HexOfJson(identity);
  const schema = spendingPositionSchema(binding);
  let saved: ReturnType<typeof parseSpendingPosition> | undefined;
  if (continuation !== undefined) {
    try {
      const bytes = checkedPage(secret, report, continuation, Restart);
      saved = parseSpendingPosition(schema, bytes);
    } catch (cause) {
      if (cause instanceof Restart)
        throw cause;
      const failure = cause instanceof Error
        ? cause
        : new Error('Spending position could not be read', { cause });
      throw new Restart(undefined, { cause: failure });
    }
  }

  /** Include the projection generation so a rebuild invalidates older positions. */
  function next(generation: number, position: number)
  {
    const payload = [binding, generation, position];
    const bytes = Buffer.from(JSON.stringify(payload));
    const encoded = bytes.toString('base64url');
    const signed = signature(secret, report, encoded);
    const encodedSignature = signed.toString('base64url');
    return `${encoded}.${encodedSignature}`;
  }
  return { after: saved?.[2] ?? 0, generation: saved?.[1], next };
}

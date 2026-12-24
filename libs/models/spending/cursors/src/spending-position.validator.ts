/** @file Check a spending page position before the reader uses it in a query. */

import { z } from 'zod';

/** Keep the report binding, generation and last position together across pages. */
export function spendingPositionSchema(binding: string)
{
  return z.tuple([z.literal(binding), z.int().nonnegative(), z.int().positive()]);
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

/** @file Check saved catalogue and policy changes before comparing their original receipts. */

import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import { messageObjectSchema } from '@opencrane/protocol-json';

const extra = z.json();
const fields = z.object({ receipt: messageObjectSchema });
const change = fields.catchall(extra);
const position = z.object({ sequence: z.int() });

/** Preserve all response fields so unexpected private data fails exact comparisons. */
export function savedChange(response: LightMyRequestResponse)
{
  return change.parse(response.json());
}

/** Obtain the review position that the following publication must reference. */
export function reviewPosition(response: LightMyRequestResponse)
{
  const result = position.parse(response.json());
  return result.sequence;
}

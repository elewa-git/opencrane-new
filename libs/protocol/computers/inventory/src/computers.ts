/** @file Check public computer details before they appear in the organisation inventory. */
import { z } from 'zod';

import { computerStatusSchema } from './status-schema.ts';

/** Distinguish a personal assistant from one owned by a team. */
const assistantKinds = ['personal', 'team'] as const;

const text = z.string();
const identifier = text.min(1);
const number = z.number();
const integer = number.int();
const timestamp = z.iso.datetime({ offset: true });

/** Show the assistant, owner and current computer without its internal credentials. */
export const computerRowSchema = z.strictObject({
  assistantId: identifier,
  ownerId: identifier,
  kind: z.enum(assistantKinds),
  computerId: identifier.nullable(),
  generation: integer.nonnegative(),
  status: computerStatusSchema,
  changedAt: timestamp,
});

/** Pair the complete list with the time Server read it, even when it is empty. */
export const computersResponseSchema = z.strictObject({
  rows: z.array(computerRowSchema),
  loadedAt: timestamp,
});

/** @file Check the saved computer and grant records that nightly Memory work relies on. */
import { z } from 'zod';

const integer = z.int();
const text = z.string();

/** Check the record of a ready computer before planning work on it. */
export const readyComputer = z.object({
  assistantId: text,
  computerId: text,
  generation: integer.positive(),
});
/** Check who a saved grant is for and what it covers. Older grants omit the kind of recipient. */
export const grantFields = z.object({
  granteeKind: text.optional(),
  granteeId: text,
  resourceType: text,
  resourceId: text,
});

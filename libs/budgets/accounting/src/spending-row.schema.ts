/** @file Check requests for a page of spending and the rows returned from the spending tables. */
import { z } from 'zod';
import { EffectEventType } from '@opencrane/events-effects';
import { defaultReportRows, maximumReportRows } from '@opencrane/protocol-models-spending/queries';
import { CallEvidence } from '@opencrane/protocol-models-spending/values';

import { effectOutcome } from './current-effects.ts';

const integer = z.int();
/** Accept a position in the event log. Zero starts a page before the first saved call. */
export const offset = integer.nonnegative();
const positive = integer.min(1);
const pageSize = positive.max(maximumReportRows);
const text = z.string();
const identifier = text.min(1);
const month = text.regex(/^\d{4}-(0[1-9]|1[0-2])$/u);
const pageInput = z.object({
  after: offset.default(0),
  limit: pageSize.default(defaultReportRows),
  payingGroupId: identifier.optional(),
  assistantId: identifier.optional(),
  month: month.optional(),
});
/** Check the filters and limits a finance reader sends for a page of calls. */
export const pageSchema = pageInput.strict();

const storedNumber = z.coerce.number<string | number>();
const storedInteger = storedNumber.int();
const nonnegative = storedInteger.nonnegative();
const nullableText = text.nullable();
const nullableCents = nonnegative.nullable();
/** Refuse a saved call whose columns no longer match what finance pages expect. */
export const callSchema = z.object({
  silo: text, reservationId: text, permitId: text,
  position: nonnegative,
  payingGroupId: nullableText, assistantId: nullableText,
  reservedAt: text, heldCents: nonnegative, settledCents: nullableCents,
  evidence: z.enum(Object.values(CallEvidence)),
});

/** Check the start and size of a page of calls that shows their current status. */
export const currentPageSchema = pageSchema.pick({ after: true, limit: true });
/** Check a page of provider reports, which can be limited to the reports for one call. */
export const effectPageSchema = currentPageSchema.extend({ permitId: identifier.optional() });
/** Check a provider report before it is saved and again when it is read. */
export const effectSchema = z.object({
  silo: text, eventId: text, permitId: text,
  position: storedInteger.positive(), time: z.iso.datetime({ offset: true }),
  type: z.enum(Object.values(EffectEventType)),
  outcome: effectOutcome.nullable(),
  costCents: nullableCents, settledCents: nullableCents,
  resolvedBy: nullableText, changeRef: nullableText,
});

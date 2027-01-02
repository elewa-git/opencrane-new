/** @file Keep each spending report within the same page limits and check its own filters. */

import { z } from 'zod';

/** Bound both the requested number of rows and the page Server may return. */
export const maximumReportRows = 50;

/** Use the same initial page size for HTTP reports and direct spending reads. */
export const defaultReportRows = 20;
const maximumContinuationLength = 4_000;
const text = z.string();
const nonEmpty = text.min(1);
const identifier = nonEmpty.regex(/^[^.*>\s]+$/u);
const continuation = nonEmpty.max(maximumContinuationLength);
const number = z.coerce.number();
const integer = number.int();
const positive = integer.min(1);
const limit = positive.max(maximumReportRows);
const page = {
  limit: limit.default(defaultReportRows),
  continuation: continuation.optional(),
};
const month = text.regex(/^\d{4}-(0[1-9]|1[0-2])$/u);

/** Select calls by their original reservation month, paying group and assistant. */
export const spendingCallsQuerySchema = z.strictObject({
  ...page,
  payingGroupId: identifier.optional(),
  assistantId: identifier.optional(),
  month: month.optional(),
});

/** Filter the saved changes by one permit, or read changes across all permits. */
export const spendingEffectsQuerySchema = z.strictObject({
  limit: page.limit,
  permitId: identifier.optional(),
  continuation: page.continuation,
});

/** Continue through the latest charge for each permit without applying a permit filter. */
export const currentEffectsQuerySchema = z.strictObject(page);

/** @file Keep routine lists and occurrence history on the same paging and replay rules. */
import { z } from 'zod';

const defaultPageSize = 20;
const maximumPageSize = 50;
const maximumCursorLength = 2_000;

const number = z.coerce.number();
const whole = number.int();
const pageSize = whole.min(1);
const bounded = pageSize.max(maximumPageSize);
const text = z.string();
const cursor = text.max(maximumCursorLength);
const checkpoint = whole.nonnegative();

/** Require a positive position for a saved routine, including positions returned as text. */
export const savedPosition = whole.positive();

/** Reject overlong continuation tokens and page sizes outside the public range. */
export const pageFields = {
  limit: bounded.default(defaultPageSize),
  continuation: cursor.optional(),
};

/** Compare both checkpoint fields before using a page from a rebuilt projection. */
export const progressSchema = z.object({ sequence: checkpoint, generation: checkpoint });

/** Check the projection again within two seconds of finishing the page. */
export const progressTimeoutMs = 2_000;

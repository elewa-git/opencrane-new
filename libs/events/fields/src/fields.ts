/** @file Give event producers and readers the same checks for money, digests and labels. */
import { z } from 'zod';

/** Match the lower-case hexadecimal representation of a SHA-256 digest. */
const HEX64 = /^[0-9a-f]{64}$/;

const text = z.string();
const integer = z.int();

/** Accept a digest where a record must omit the original arguments or credentials. */
export const digestSchema = text.regex(HEX64, 'expected a sha-256 hex digest, not the raw value');

/** Require a non-empty identifier when the event has no stricter identifier format. */
export const id = text.min(1);

/** Link an event to its original request, including references qualified by dots or colons. */
export const requestReferenceSchema = text.regex(/^[\w:.-]{1,300}$/u);

/** Accept only safe non-negative integers representing whole euro cents. */
export const centsSchema = integer.nonnegative();

const invalidReasonMessage =
  'reason must be a short snake_case code such as "model_error", not free text';

/** Keep the reason short and reject free text that could disclose a private message. */
export const reasonCodeSchema = text.regex(/^[a-z][a-z0-9_]{1,63}$/, invalidReasonMessage);

/** Reject a NUL in a team or assistant name without changing the recorded text. */
export function hasNoNul(value: string)
{
  return !value.includes('\0');
}

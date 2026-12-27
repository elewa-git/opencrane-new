/** @file Check log values, bound nested data and remove secrets from the finished output. */
import { z } from 'zod';

import type { LogFields, LogValue } from '@opencrane/observability-redaction/types';
import { isSensitiveFieldName } from '@opencrane/observability-redaction/names';
import { REDACTED_VALUE, redactUrl } from '@opencrane/observability-redaction';

/** Write this marker when data is nested deeper than MAX_DEPTH. */
const TRUNCATED = '[Truncated]';

/** Stop at this depth so a large or hostile record cannot exhaust the stack. */
const MAX_DEPTH = 12;

// Check one level at a time. An object here promises no type for its children.
// JSON.parse checks the syntax of a complete line. Direct fields follow the same checks.
const container = z.custom<object>(z.util.isObject);
const list = z.custom<object>(Array.isArray);
const nonFinite = z.literal([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]);
const field = z.union([
  z.string(), z.number(), z.boolean(), z.null(), z.undefined(), container, list, nonFinite, z.nan(),
]);

/**
 * Check a rejected value before giving it to the logger. Keep Error instances
 * for the serialiser and hide unsupported values. Only the final log line
 * has private fields removed, so never send this intermediate value to clients.
 */
export const logCauseSchema = field.catch(REDACTED_VALUE);

const serviceLogValue = z.union([field, z.bigint()]);

/**
 * Keep direct service logs compatible with Pino. It writes big integers as
 * numbers and omits functions and symbols. Only the finished line is redacted.
 */
export const serviceLogCause = serviceLogValue.catch(undefined);

const entries = z.array(z.tuple([z.string(), field]));
const optionalText = z.string().optional().catch(undefined);

/** Copy only checked values, hiding private fields and queries before returning them. */
function sanitizeValue(value: z.infer<typeof field>, depth: number): LogValue
{
  if (typeof value === 'string')
    return redactUrl(value);
  if (value === null || typeof value !== 'object')
    return value;

  const databaseError = safeDatabaseError(value);
  if (databaseError)
    return databaseError;
  if (depth >= MAX_DEPTH)
    return TRUNCATED;
  if (Array.isArray(value))
  {
    const length = value.length;
    const copied = new Array<LogValue>(length);
    for (let index = 0; index < length; index++)
    {
      if (index in value)
        copied[index] = sanitizeValue(field.parse(value[index]), depth + 1);
    }
    return copied;
  }

  const checked = entries.parse(Object.entries(value));
  const sanitised: [string, LogValue][] = [];
  for (const [name, nested] of checked)
  {
    const count = typeof nested === 'number' ? nested : undefined;
    if (isSensitiveFieldName(name, count))
      sanitised.push([name, REDACTED_VALUE]);
    else
      sanitised.push([name, sanitizeValue(nested, depth + 1)]);
  }
  // Create own properties so "__proto__" stays a field instead of changing the prototype.
  return Object.fromEntries(sanitised);
}

/** Preserve only the error code because other fields may contain private data. */
function safeDatabaseError(value: object): Record<string, string> | undefined
{
  const code = optionalText.parse(Reflect.get(value, 'code'));
  const severity = optionalText.parse(Reflect.get(value, 'severity'));
  if (code === undefined || !/^[A-Z0-9]{5}$/u.test(code) || severity === undefined)
    return undefined;
  return { type: 'DatabaseError', code, message: 'Database operation failed' };
}

/**
 * Copy plain data such as parsed JSON, hiding sensitive fields and URL queries
 * at any depth. If walking fails, return one redaction marker so data stays hidden.
 */
export function sanitizeLogFields(fields: LogFields): LogFields
{
  try {
    const value = sanitizeValue(field.parse(fields), 0);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return { logFields: REDACTED_VALUE };
    }
    return Object.fromEntries(Object.entries(value));
  } catch {
    return { logFields: REDACTED_VALUE };
  }
}

/**
 * Clean one finished pino log line (JSON ending in a newline) before writing it.
 * Run every record here so no call, child logger, serializer or error field skips it.
 *
 * Replace invalid JSON or a line that cannot be walked with a fixed error line,
 * so its text is never written. Parsing and writing the line again rounds
 * numbers above 2^53, so log those as strings.
 */
export function sanitizeLogLine(line: string): string {
  try {
    const parsed = field.parse(JSON.parse(line));
    const sanitised = sanitizeValue(parsed, 0);
    return `${JSON.stringify(sanitised)}\n`;
  } catch {
    return `${JSON.stringify({ level: 50, time: Date.now(), msg: 'log line dropped: it could not be sanitised' })}\n`;
  }
}

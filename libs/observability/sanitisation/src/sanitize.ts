/** @file Check log values, bound nested data and remove secrets from the finished output. */
import { z } from 'zod';

import type { LogFields, LogValue } from '@opencrane/observability-redaction/types';
import { isSensitiveFieldName } from '@opencrane/observability-redaction/names';
import { REDACTED_VALUE, redactUrl } from '@opencrane/observability-redaction';

/** Keep a stable label for database failures with private details removed. */
const DATABASE_ERROR = 'DatabaseError';

/** Replace database error text that could quote private values. */
const DATABASE_FAILURE_MESSAGE = 'Database operation failed';

/** Use Pino’s error level for a log line that cannot be read safely. */
const INVALID_LINE_LEVEL = 50;

/** Describe a dropped line without echoing any of its text. */
const INVALID_LINE_MESSAGE = 'log line dropped: it could not be sanitised';

/** Replace a nested container when the walk reaches MAX_DEPTH. */
const TRUNCATED = '[Truncated]';

/** Stop at this depth so a large or hostile record cannot exhaust the stack. */
const MAX_DEPTH = 12;

/** Check the outer object now and check its children separately as the walk reaches them. */
const container = z.custom<object>(z.util.isObject);
/** Accept an array without reading any of its elements ahead of the depth check. */
const list = z.custom<object>(Array.isArray);
/** Preserve both infinities until JSON serialisation turns them into null. */
const nonFinite = z.literal([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]);
/** Check one level of a log value from a record or parsed JSON line. */
const field = z.union([
  z.string(), z.number(), z.boolean(), z.null(), z.undefined(), container, list, nonFinite, z.nan(),
]);

/**
 * Check a rejected value before giving it to the logger. Keep Error instances
 * for the serialiser and hide unsupported values. Only the final log line
 * has private fields removed, so never send this intermediate value to clients.
 */
export const logCauseSchema = field.catch(REDACTED_VALUE);

/** Keep Pino’s support for big integers when a service reports an error directly. */
const serviceLogValue = z.union([field, z.bigint()]);

/**
 * Keep direct service logs compatible with Pino. It writes big integers as
 * numbers and omits functions and symbols. Only the finished line is redacted.
 */
export const serviceLogCause = serviceLogValue.catch(undefined);

/** Read only validated names and values when copying an object. */
const entries = z.array(z.tuple([z.string(), field]));

/** Database errors have text fields which can be absent on other logged objects. */
const text = z.string();
const optional = text.optional();
const optionalText = optional.catch(undefined);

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
  return { type: DATABASE_ERROR, code, message: DATABASE_FAILURE_MESSAGE };
}

/**
 * Copy plain data such as parsed JSON, hiding sensitive fields and URL queries
 * at any depth. If walking fails, return one redaction marker so data stays hidden.
 */
export function sanitizeLogFields(fields: LogFields): LogFields
{
  try
  {
    const value = sanitizeValue(field.parse(fields), 0);
    if (value === null || typeof value !== 'object' || Array.isArray(value))
    {
      return { logFields: REDACTED_VALUE };
    }
    return Object.fromEntries(Object.entries(value));
  }
  catch
  {
    return { logFields: REDACTED_VALUE };
  }
}

/**
 * Clean one finished Pino log line (JSON ending in a newline) before writing it.
 * Run every record here so no call, child logger, serialiser or error field skips it.
 *
 * Replace invalid JSON or a line that cannot be walked with a fixed error line,
 * so its text is never written. Parsing and writing the line again rounds
 * numbers above 2^53, so log those as strings.
 */
export function sanitizeLogLine(line: string): string
{
  try
  {
    const parsed = field.parse(JSON.parse(line));
    const sanitised = sanitizeValue(parsed, 0);
    return `${JSON.stringify(sanitised)}\n`;
  }
  catch
  {
    const failure = { level: INVALID_LINE_LEVEL, time: Date.now(), msg: INVALID_LINE_MESSAGE };
    return `${JSON.stringify(failure)}\n`;
  }
}

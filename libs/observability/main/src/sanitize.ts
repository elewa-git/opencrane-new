// Copied from OpenCrane 1 (10abd0ef6).
import { isSensitiveFieldName } from './names.ts';
import { REDACTED_VALUE, redactUrl } from './redact.ts';

/** Write this marker when data is nested deeper than MAX_DEPTH. */
const TRUNCATED = '[Truncated]';

/** Stop at this depth so a large or hostile record cannot exhaust the stack. */
const MAX_DEPTH = 12;

/** Copy `value`, hide sensitive fields, and remove URL details from every string. */
function sanitizeValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') {
    return redactUrl(value);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const databaseError = safeDatabaseError(value);
  if (databaseError) {
    return databaseError;
  }
  if (depth >= MAX_DEPTH) {
    return TRUNCATED;
  }
  function sanitiseItem(item: unknown) {
    return sanitizeValue(item, depth + 1);
  }
  if (Array.isArray(value)) {
    return value.map(sanitiseItem);
  }
  function sanitiseEntry([name, nested]: [string, unknown]): [string, unknown] {
    if (isSensitiveFieldName(name, nested)) {
      return [name, REDACTED_VALUE];
    }
    return [name, sanitizeValue(nested, depth + 1)];
  }
  const entries: [string, unknown][] = Object.entries(value);
  const sanitised = entries.map(sanitiseEntry);
  // Create own properties so "__proto__" stays a field instead of changing the prototype.
  return Object.fromEntries(sanitised);
}

function safeDatabaseError(value: object): Record<string, string> | undefined {
  const code: unknown = Reflect.get(value, 'code');
  const severity: unknown = Reflect.get(value, 'severity');
  if (typeof code !== 'string' || !/^[A-Z0-9]{5}$/u.test(code) ||
      typeof severity !== 'string') {
    return undefined;
  }
  // Exclude PostgreSQL messages, stacks, detail and context because they may quote private values.
  return { type: 'DatabaseError', code, message: 'Database operation failed' };
}

/**
 * Copy plain data such as parsed JSON, hiding sensitive fields and URL queries
 * at any depth. If walking fails, return one redaction marker so data stays hidden.
 */
export function sanitizeLogFields(fields: Record<string, unknown>): Record<string, unknown> {
  try {
    const value = sanitizeValue(fields, 0);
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
    return `${JSON.stringify(sanitizeValue(JSON.parse(line), 0))}\n`;
  } catch {
    return `${JSON.stringify({ level: 50, time: Date.now(), msg: 'log line dropped: it could not be sanitised' })}\n`;
  }
}

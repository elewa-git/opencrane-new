/** @file Read a log record without losing fields with unusual JSON keys. */
import { z } from 'zod';
import type { LogFields } from '@opencrane/observability-redaction/types';

// JSON.parse checks every nested value. Check the root separately so a record
// copy cannot drop fields called "__proto__" before the test inspects them.
const parsedLogObject = z.custom<LogFields>(z.util.isObject);

/** Read one complete line and reject malformed JSON, arrays and scalar values. */
export function parseLogLine(line: string): LogFields
{
  return parsedLogObject.parse(JSON.parse(line));
}

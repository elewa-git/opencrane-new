/** @file Describe the request data that all log lines in a scope may share. */
import type { LogFields } from './sanitize.types.ts';

/** Fields carried through one request or handler run. */
export interface LogContext
{
  /** Correlation id for this request or handler run. */
  requestId?: string;
  /** Extra fields merged into every log line written inside the scope. */
  extra?: LogFields;
}

/** @file Create a service logger that redacts every line before writing it. */
import pino from 'pino';

import { contextMixin } from '@opencrane/observability-context';
import { sanitizeLogLine } from '@opencrane/observability-sanitisation';

import type { CreateLoggerOptions, Logger } from './service-logger.types.ts';

/** Record informational messages when neither the caller nor the environment sets a level. */
const DEFAULT_LOG_LEVEL = 'info';

/** Write to standard output when a service supplies no log destination. */
const STANDARD_OUTPUT_DESCRIPTOR = 1;

/**
 * Give each service a named Pino logger. Attach the active request and trace
 * details to its records. Check the finished line before writing it, including
 * any fields that came from a child logger or a custom serialiser.
 */
export function createLogger(name: string, options: CreateLoggerOptions = {}): Logger
{
  const level = options.level ?? process.env['LOG_LEVEL'] ?? DEFAULT_LOG_LEVEL;
  const serializers = options.serializers ?? {};
  const hooks = { streamWrite: sanitizeLogLine };
  const settings = { name, level, mixin: contextMixin, serializers, hooks };
  const output = { fd: STANDARD_OUTPUT_DESCRIPTOR, sync: true };
  const destination = options.destination ?? pino.destination(output);
  return pino(settings, destination);
}

/** @file Create a service logger that redacts every line before writing it. */
import pino from 'pino';

import { contextMixin } from '@opencrane/observability-context';
import { sanitizeLogLine } from '@opencrane/observability-sanitisation';

import type { CreateLoggerOptions } from './logger.types.ts';
import type { Logger } from './service-logger.types.ts';

/**
 * Create a pino logger that writes one JSON line per record to stdout (or
 * `opts.destination`), with:
 * - Add the active request id and OpenTelemetry trace/span id to each line.
 * - Hide sensitive fields and remove URL queries at every depth, including
 *   child loggers, so each call cannot forget to clean its data.
 *
 * @param name Add this service name to every record.
 */
export function createLogger(name: string, opts: CreateLoggerOptions = {}): Logger {
  return pino(
    {
      name,
      level: opts.level ?? process.env['LOG_LEVEL'] ?? 'info',
      mixin: contextMixin,
      serializers: opts.serializers ?? {},
      hooks: { streamWrite: sanitizeLogLine },
    },
    opts.destination ?? pino.destination({ fd: 1, sync: true }),
  );
}

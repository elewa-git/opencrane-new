/** @file Send the service logger to memory for assertions on its real output. */
import { createLogger } from '../src/logger.ts';
import type { CreateLoggerOptions } from '../src/service-logger.types.ts';
import { memorySink } from '@opencrane/logging-fixture';

/** Exercise Pino's real serialisers and the same final redaction as a service. */
export function recordingLogger(options: Omit<CreateLoggerOptions, 'destination'> = {})
{
  const sink = memorySink();
  const settings = { destination: sink.stream, level: 'info', ...options };
  const logger = createLogger('test', settings);
  return { ...sink, logger };
}

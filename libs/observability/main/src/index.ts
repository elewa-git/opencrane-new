// Share logging, secret removal and tracing across OpenCrane services.
//
// - Write JSON logs, hide sensitive fields and URL queries, and add request and
//   trace ids to each line.
// - Carry request details through async work without passing a logger or id around.
// - Remove URL queries and fragments, including those in messages.
// - Record each handler run in a span and log its handler, event, stream and attempt.
// - Start and stop OpenTelemetry; keep it off unless the endpoint is configured.
export { createLogger, type Logger } from './logger.ts';
export type { CreateLoggerOptions, LogDestination } from './logger.types.ts';
export { runWithContext, getContext, contextMixin } from './context.ts';
export type { LogContext } from './context.types.ts';
export { redactUrl, REDACTED_VALUE } from './redact.ts';
export type { LogFields, LogValue } from './sanitize.types.ts';
export { logCauseSchema, sanitizeLogFields, sanitizeLogLine } from './sanitize.ts';
export { runHandler } from './handler-log.ts';
export type { HandlerRun } from './handler-log.types.ts';
export { startTelemetry, shutdownTelemetry, resolveTelemetryEnabled } from './telemetry.ts';
export type { TelemetryOptions } from './telemetry.types.ts';

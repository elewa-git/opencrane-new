/** @file Link a worker's logs and trace to one attempt to handle a saved event. */
import { SpanStatusCode, isSpanContextValid, trace } from '@opentelemetry/api';
import type { Attributes, Span } from '@opentelemetry/api';
import type { Logger } from 'pino';
import type { z } from 'zod';

import { getContext, runWithContext } from '@opencrane/observability-context';
import type { HandlerRun } from './handler-log.types.ts';
import { REDACTED_VALUE } from '@opencrane/observability-redaction';
import { logCauseSchema } from '@opencrane/observability-sanitisation';

const tracer = trace.getTracer('@opencrane/observability');

/** Distinguish the start of an attempt from the two possible outcomes in service logs. */
const HandlerMessage = {
  /** Record the attempt before the worker starts work. */
  Started: 'handler.started',
  /** Record the elapsed time once the handler returns. */
  Completed: 'handler.completed',
  /** Record the elapsed time and the checked cause before rethrowing. */
  Failed: 'handler.failed',
} as const;

/** Share the handler fields with the span and omit the all-zero id of an inactive tracer. */
function runFields(run: HandlerRun, span: Span): Attributes
{
  const fields: Attributes = {
    handler: run.handler,
    event_id: run.eventId,
    event_type: run.eventType,
    stream: run.stream,
    attempt: run.attempt,
  };
  const context = span.spanContext();
  if (isSpanContextValid(context))
    fields['trace_id'] = context.traceId;
  return fields;
}

/** Measure complete attempts in whole milliseconds on both success and failure. */
function timedFields(fields: Attributes, startedAt: number): Attributes
{
  const elapsed = performance.now() - startedAt;
  return { ...fields, duration_ms: Math.round(elapsed) };
}

/**
 * Keep the original error for OpenTelemetry. Avoid calling arbitrary conversion
 * methods on a rejected object, which can expose private data or replace the failure.
 */
function traceException(cause: z.output<typeof logCauseSchema>): Error
{
  if (cause instanceof Error)
    return cause;
  if (cause !== null && typeof cause === 'object')
    return new Error(REDACTED_VALUE);
  return new Error(String(cause));
}

/** Finish the span on every path and leave retry decisions to the caller. */
async function recordAttempt<Result>(
  logger: Logger,
  fields: Attributes,
  span: Span,
  handle: () => Promise<Result>,
): Promise<Result>
{
  const startedAt = performance.now();
  logger.info(fields, HandlerMessage.Started);
  try {
    const result = await handle();
    const completed = timedFields(fields, startedAt);
    logger.info(completed, HandlerMessage.Completed);
    span.setStatus({ code: SpanStatusCode.OK });
    return result;
  } catch (cause) {
    const err = logCauseSchema.parse(cause);
    const failed = { ...timedFields(fields, startedAt), err };
    logger.error(failed, HandlerMessage.Failed);
    const exception = traceException(err);
    span.recordException(exception);
    span.setStatus({ code: SpanStatusCode.ERROR, message: exception.message });
    throw cause;
  } finally {
    span.end();
  }
}

/**
 * Record a handler attempt in its own span. Inherit the request id and extra fields
 * from the outer scope. Prefer the current handler's fields when names overlap.
 * Return the handler's result or rethrow its original failure.
 */
export async function runHandler<Result>(
  logger: Logger,
  run: HandlerRun,
  handle: () => Promise<Result>,
): Promise<Result>
{
  /** Attach this attempt to log lines produced by nested work. */
  function withSpan(span: Span): Promise<Result>
  {
    const fields = runFields(run, span);
    span.setAttributes(fields);
    const outer = getContext();
    const extra = { ...outer?.extra, ...fields };
    const context = { ...outer, extra };

    /** Run after the handler's context is active so the first log line inherits it too. */
    function withContext(): Promise<Result>
    {
      return recordAttempt(logger, fields, span, handle);
    }

    return runWithContext(context, withContext);
  }

  return tracer.startActiveSpan(run.handler, withSpan);
}

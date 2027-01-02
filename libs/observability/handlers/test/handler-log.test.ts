/** @file Check the fields and traces a worker produces on each handler attempt. */
import { SpanStatusCode, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, assert, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { getContext, runWithContext } from '@opencrane/observability-context';
import { recordingLogger } from '@opencrane/observability/testing/recording-logger';

import { runHandler } from '../src/handler-log.ts';
import { observedEvent, run, succeed } from './attempt.ts';

/** OpenTelemetry keeps the first provider that supplies a tracer. */
const exporter = new InMemorySpanExporter();

/** Register a single provider for this test file. */
function registerProvider()
{
  const spanProcessors = [new SimpleSpanProcessor(exporter)];
  const settings = { spanProcessors };
  const provider = new BasicTracerProvider(settings);
  trace.setGlobalTracerProvider(provider);
}

/** Give each test only the records written in its own attempt. */
function clearTraces()
{
  exporter.reset();
}

/** Release the provider before leaving this test worker. */
function disableTracing()
{
  trace.disable();
}

beforeAll(registerProvider);
beforeEach(clearTraces);
afterAll(disableTracing);

/** Pin the emitted field names independently of the input. */
const expectedFields = {
  handler: 'settle-budget',
  event_id: 'evt_1',
  event_type: observedEvent,
  stream: 'budget-acme',
  attempt: 1,
};

/** Read the elapsed time from the actual log record. */
const measured = z.object({ duration_ms: z.number() });

/** Check for a complete trace identifier on the record. */
const traceId = z.string();

/** Match a trace id in its lower-case hexadecimal form. */
const traceFormat = /^[a-f0-9]{32}$/u;

/** Complete a handler whose caller needs only confirmation. */
function finish(): Promise<void>
{
  return Promise.resolve();
}

/** Check the result as well as the start and completion messages. */
async function recordSuccessfulRun()
{
  const { logger, lines } = recordingLogger();
  const result = await runHandler(logger, run, succeed);
  assert.strictEqual(result, 'ok');

  const records = lines();
  assert.lengthOf(records, 2);
  const [started, completed] = records;
  assert.isDefined(started);
  assert.isDefined(completed);
  const startFields = { level: 30, msg: 'handler.started' };
  const completeFields = { level: 30, msg: 'handler.completed' };
  assert.include(started, startFields);
  assert.include(completed, completeFields);
  const elapsed = measured.parse(completed);
  assert.isAtLeast(elapsed.duration_ms, 0);
  for (const record of records)
  {
    assert.include(record, expectedFields);
    const identifier = traceId.parse(record['trace_id']);
    assert.match(identifier, traceFormat);
  }
  assert.strictEqual(started['trace_id'], completed['trace_id']);
}

/** Check that the exporter sees one successful attempt and all its details. */
async function recordOneSpan()
{
  const { logger } = recordingLogger();
  await runHandler(logger, run, succeed);

  const spans = exporter.getFinishedSpans();
  assert.lengthOf(spans, 1);
  const [span] = spans;
  assert.isDefined(span);
  assert.strictEqual(span.name, 'settle-budget');
  assert.strictEqual(span.status.code, SpanStatusCode.OK);
  assert.include(span.attributes, expectedFields);
  const identifier = traceId.parse(span.attributes['trace_id']);
  assert.match(identifier, traceFormat);
}

/** Compare the original exception, the log record and the finished span. */
async function recordFailedRun()
{
  const { logger, lines } = recordingLogger();
  const errorCall = vi.spyOn(logger, 'error');
  const boom = new Error('settlement failed');

  /** Fail synchronously so both rejection and throw paths have coverage. */
  function fail(): never
  {
    throw boom;
  }

  const pending = runHandler<never>(logger, run, fail);
  const failure = expect(pending).rejects;
  await failure.toBe(boom);

  const failureFields = z.object({ err: z.instanceof(Error) });
  const fields = failureFields.parse(errorCall.mock.calls[0]?.[0]);
  assert.strictEqual(fields.err, boom);
  const records = lines();
  assert.lengthOf(records, 2);
  const [, failed] = records;
  assert.isDefined(failed);
  const expected = { level: 50, msg: 'handler.failed' };
  assert.include(failed, expected);
  const elapsed = measured.parse(failed);
  assert.isAtLeast(elapsed.duration_ms, 0);
  const loggedError = z.object({ type: z.string(), message: z.string() });
  const details = loggedError.parse(failed['err']);
  assert.strictEqual(details.type, 'Error');
  assert.strictEqual(details.message, boom.message);

  const spans = exporter.getFinishedSpans();
  assert.lengthOf(spans, 1);
  assert.strictEqual(spans[0]?.status.code, SpanStatusCode.ERROR);
}

/** Require a distinct trace id even when the retry processes the same event. */
async function separateTraces()
{
  const first = recordingLogger();
  const second = recordingLogger();
  const retry = { ...run, attempt: 2 };
  await runHandler(first.logger, run, finish);
  await runHandler(second.logger, retry, finish);

  const [start] = first.lines();
  const [retryStart] = second.lines();
  const original = traceId.parse(start?.['trace_id']);
  const retried = traceId.parse(retryStart?.['trace_id']);
  assert.notStrictEqual(original, retried);
}

/** Carry the parent request id and its extra fields into the handler's logs. */
async function inheritOuterContext()
{
  const { logger, lines } = recordingLogger();
  const context = { requestId: 'req_7', extra: { silo: 'acme' } };

  /** Write one line from inside the operation being measured. */
  function logInsideHandler(): Promise<void>
  {
    logger.info('inside the handler');
    return Promise.resolve();
  }

  /** Start the handler after the parent context is active. */
  function perform(): Promise<void>
  {
    return runHandler(logger, run, logInsideHandler);
  }

  await runWithContext(context, perform);
  const [, inside] = lines();
  assert.isDefined(inside);
  const expected = {
    ...expectedFields,
    msg: 'inside the handler',
    request_id: 'req_7',
    silo: 'acme',
  };
  assert.include(inside, expected);
}

/** Record the failure without exposing private fields attached to the error. */
async function protectCredentials()
{
  const { logger, text } = recordingLogger();
  const credentials = {
    config: { headers: { authorization: 'Bearer SECRET_RUNHANDLER' } },
    apiKey: 'SECRET_RH_APIKEY',
  };
  const secretError = Object.assign(new Error('openfga write failed'), credentials);

  /** Reject with the same error the caller needs to handle. */
  function reject(): Promise<void>
  {
    return Promise.reject(secretError);
  }

  const pending = runHandler(logger, run, reject);
  const failure = expect(pending).rejects;
  await failure.toBe(secretError);
  const output = text();
  assert.include(output, 'handler.failed');
  assert.notMatch(output, /SECRET_/u);
}

/** Keep the rejected symbol for the caller while redacting both outputs. */
async function hideUnsupportedCause()
{
  const { logger, lines } = recordingLogger();
  const cause = Symbol('PRIVATE_CAUSE');
  const reject = vi.fn<() => Promise<void>>();
  reject.mockRejectedValueOnce(cause);
  const pending = runHandler(logger, run, reject);
  const failure = expect(pending).rejects;
  await failure.toBe(cause);

  const [, failed] = lines();
  assert.isDefined(failed);
  const expected = { msg: 'handler.failed', err: '[Redacted]' };
  assert.include(failed, expected);
  const [span] = exporter.getFinishedSpans();
  assert.isDefined(span);
  assert.strictEqual(span.status.message, '[Redacted]');
  const events = JSON.stringify(span.events);
  assert.notInclude(events, 'PRIVATE_CAUSE');
}

/** Preserve a real operation name in the service log even when the trace hides the object. */
const ExampleOperation = {
  /** Represent the save that failed in the handler. */
  Save: 'save',
} as const;

/** Check the redacted trace and the usable fields in the service log. */
async function preserveObjectFailure()
{
  const { logger, lines } = recordingLogger();
  const cause = {
    operation: ExampleOperation.Save,
    /** Fail the test if the recorder tries the object's own conversion. */
    toString(): string
    {
      throw new Error('The trace must not invoke a custom conversion');
    },
  };
  const reject = vi.fn<() => Promise<void>>();
  reject.mockRejectedValueOnce(cause);
  const pending = runHandler(logger, run, reject);
  const failure = expect(pending).rejects;
  await failure.toBe(cause);

  const [, failed] = lines();
  const loggedError = z.object({ operation: z.string() });
  const details = loggedError.parse(failed?.['err']);
  assert.strictEqual(details.operation, 'save');
  const [span] = exporter.getFinishedSpans();
  assert.strictEqual(span?.status.message, '[Redacted]');
}

it('links the start and completion records with the same trace id', recordSuccessfulRun);
it('records the handler fields on one successful span', recordOneSpan);
it('logs the original failure, marks the span and rethrows the error', recordFailedRun);
it('starts a different trace for each attempt', separateTraces);
it('keeps the outer request id and extra fields on logs inside the handler', inheritOuterContext);
it('removes credentials attached to a thrown error', protectCredentials);
it('redacts unsupported causes in logs and traces and rethrows the cause', hideUnsupportedCause);
it('keeps ordinary fields and avoids arbitrary conversion in a trace', preserveObjectFailure);

/** Keep the first operation open while the second one finishes through the same logger. */
async function isolateConcurrentAttempts()
{
  const { logger, lines } = recordingLogger();
  const release = Promise.withResolvers<void>();
  const secondRun = { ...run, eventId: 'evt_2', stream: 'budget-bravo' };
  const firstRequest = { requestId: 'request-a', extra: { silo: 'acme' } };
  const secondRequest = { requestId: 'request-b', extra: { silo: 'bravo' } };

  /** Log only after the other request has restored its parent context. */
  async function resumeFirst()
  {
    await release.promise;
    logger.info('resumed first request');
  }

  /** Write from the second request while the first is still waiting. */
  function finishSecond(): Promise<void>
  {
    logger.info('inside second request');
    return Promise.resolve();
  }

  /** Start one handler inside the first request. */
  function startFirst(): Promise<void>
  {
    return runHandler(logger, run, resumeFirst);
  }

  /** Use the same handler name and logger for the second request. */
  function startSecond(): Promise<void>
  {
    return runHandler(logger, secondRun, finishSecond);
  }

  const first = runWithContext(firstRequest, startFirst);
  try
  {
    await runWithContext(secondRequest, startSecond);
  }
  finally
  {
    release.resolve();
    await first;
  }
  assert.isUndefined(getContext());

  const records = lines();
  assert.lengthOf(records, 6);
  const firstTrace = traceId.parse(records[0]?.['trace_id']);
  const secondTrace = traceId.parse(records[1]?.['trace_id']);
  assert.notStrictEqual(firstTrace, secondTrace);
  const firstFields = {
    request_id: 'request-a', event_id: 'evt_1', stream: 'budget-acme',
    silo: 'acme', trace_id: firstTrace,
  };
  const secondFields = {
    request_id: 'request-b', event_id: 'evt_2', stream: 'budget-bravo',
    silo: 'bravo', trace_id: secondTrace,
  };
  const expected = [firstFields, secondFields, secondFields, secondFields, firstFields, firstFields];
  for (const [index, fields] of expected.entries())
  {
    const record = records[index];
    assert.isDefined(record);
    assert.include(record, fields);
  }
  assert.strictEqual(records[2]?.['msg'], 'inside second request');
  assert.strictEqual(records[4]?.['msg'], 'resumed first request');
}

it('keeps two concurrent requests separate across the handler and logger', isolateConcurrentAttempts);

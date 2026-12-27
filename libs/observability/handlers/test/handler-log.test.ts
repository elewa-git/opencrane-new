/** @file Check the fields and traces a worker produces on each handler attempt. */
import { SpanStatusCode, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { runWithContext } from '@opencrane/observability/context';
import { runHandler } from '../src/handler-log.ts';
import { recordingLogger } from '@opencrane/observability/testing/recording-logger';

// OpenTelemetry keeps the first real tracer it resolves. Keep one provider and clear
// its records between tests so each test sees only its own spans.
const exporter = new InMemorySpanExporter();

beforeAll(() => {
  const spanProcessors = [new SimpleSpanProcessor(exporter)];
  const provider = new BasicTracerProvider({ spanProcessors });
  trace.setGlobalTracerProvider(provider);
});

beforeEach(() => {
  exporter.reset();
});

afterAll(() => {
  trace.disable();
});

const run = {
  handler: 'settle-budget',
  eventId: 'evt_1',
  eventType: 'effect.observed',
  stream: 'budget-acme',
  attempt: 1,
};

const expectedFields = {
  handler: 'settle-budget',
  event_id: 'evt_1',
  event_type: 'effect.observed',
  stream: 'budget-acme',
  attempt: 1,
};

async function recordSuccessfulRun()
{
  const { logger, lines } = recordingLogger();

  const result = await runHandler(logger, run, () => Promise.resolve('ok'));

  expect(result).toBe('ok');
  const records = lines();
  expect(records).toHaveLength(2);
  expect(records[0]).toMatchObject({ level: 30, msg: 'handler.started' });
  expect(records[1]).toMatchObject({ level: 30, msg: 'handler.completed' });
  expect(records[1]?.['duration_ms']).toBeGreaterThanOrEqual(0);
  for (const record of records)
  {
    expect(record).toMatchObject(expectedFields);
    expect(record['trace_id']).toMatch(/^[a-f0-9]{32}$/u);
  }
  expect(records[0]?.['trace_id']).toBe(records[1]?.['trace_id']);
}

async function recordOneSpan()
{
  const { logger } = recordingLogger();
  await runHandler(logger, run, () => Promise.resolve('ok'));

  const spans = exporter.getFinishedSpans();
  expect(spans).toHaveLength(1);
  expect(spans[0]?.name).toBe('settle-budget');
  expect(spans[0]?.status.code).toBe(SpanStatusCode.OK);
  expect(spans[0]?.attributes).toMatchObject(expectedFields);
  expect(spans[0]?.attributes['trace_id']).toMatch(/^[0-9a-f]{32}$/u);
}

async function recordFailedRun()
{
  const { logger, lines } = recordingLogger();
  const errorCall = vi.spyOn(logger, 'error');
  const boom = new Error('settlement failed');
  function fail(): never
  {
    throw boom;
  }

  await expect(runHandler(logger, run, fail)).rejects.toBe(boom);

  // Check both the original error before serialisation and the record the operator sees.
  const failureFields = z.object({ err: z.instanceof(Error) });
  const fields = failureFields.parse(errorCall.mock.calls[0]?.[0]);
  expect(fields.err).toBe(boom);
  const records = lines();
  expect(records).toHaveLength(2);
  expect(records[1]).toMatchObject({ level: 50, msg: 'handler.failed' });
  expect(records[1]?.['duration_ms']).toBeGreaterThanOrEqual(0);
  expect(records[1]?.['err']).toMatchObject({ type: 'Error', message: boom.message });

  const spans = exporter.getFinishedSpans();
  expect(spans).toHaveLength(1);
  expect(spans[0]?.status.code).toBe(SpanStatusCode.ERROR);
}

async function separateTraces()
{
  const first = recordingLogger();
  const second = recordingLogger();
  const retry = { ...run, attempt: 2 };
  await runHandler(first.logger, run, () => Promise.resolve());
  await runHandler(second.logger, retry, () => Promise.resolve());

  const [start] = first.lines();
  const [retryStart] = second.lines();
  expect(start?.['trace_id']).not.toBe(retryStart?.['trace_id']);
}

async function inheritOuterContext()
{
  const { logger, lines } = recordingLogger();
  const context = { requestId: 'req_7', extra: { silo: 'acme' } };
  function logInsideHandler(): Promise<void>
  {
    logger.info('inside the handler');
    return Promise.resolve();
  }

  await runWithContext(context, () => runHandler(logger, run, logInsideHandler));

  const [, inside] = lines();
  expect(inside).toMatchObject({
    ...expectedFields,
    msg: 'inside the handler',
    request_id: 'req_7',
    silo: 'acme',
  });
}

async function protectCredentials()
{
  const { logger, text } = recordingLogger();
  const credentials = {
    config: { headers: { authorization: 'Bearer SECRET_RUNHANDLER' } },
    apiKey: 'SECRET_RH_APIKEY',
  };
  const secretError = Object.assign(new Error('openfga write failed'), credentials);

  await expect(runHandler(logger, run, () => Promise.reject(secretError))).rejects.toBe(secretError);

  expect(text()).toContain('handler.failed');
  expect(text()).not.toMatch(/SECRET_/u);
}

async function hideUnsupportedCause()
{
  const { logger, lines } = recordingLogger();
  const failure = Symbol('PRIVATE_CAUSE');

  const reject = vi.fn<() => Promise<void>>();
  reject.mockRejectedValueOnce(failure);
  await expect(runHandler(logger, run, reject)).rejects.toBe(failure);

  const [, failed] = lines();
  expect(failed).toMatchObject({ msg: 'handler.failed', err: '[Redacted]' });
  const [span] = exporter.getFinishedSpans();
  expect(span?.status.message).toBe('[Redacted]');
  expect(JSON.stringify(span?.events)).not.toContain('PRIVATE_CAUSE');
}

it('links the start and completion records with the same trace id', recordSuccessfulRun);
it('records the handler fields on one successful span', recordOneSpan);
it('logs the original failure, marks the span and rethrows the error', recordFailedRun);
it('starts a different trace for each attempt', separateTraces);
it('keeps the outer request id and extra fields on logs inside the handler', inheritOuterContext);
it('removes credentials attached to a thrown error', protectCredentials);
it('redacts unsupported causes in logs and traces and rethrows the cause', hideUnsupportedCause);

async function preserveObjectFailure()
{
  const { logger, lines } = recordingLogger();
  const failure = {
    operation: 'save',
    toString(): string
    {
      throw new Error('The trace must not invoke a custom conversion');
    },
  };
  const reject = vi.fn<() => Promise<void>>();
  reject.mockRejectedValueOnce(failure);

  await expect(runHandler(logger, run, reject)).rejects.toBe(failure);

  const [, failed] = lines();
  expect(failed?.['err']).toMatchObject({ operation: 'save' });
  const [span] = exporter.getFinishedSpans();
  expect(span?.status.message).toBe('[Redacted]');
}

it('keeps ordinary fields and avoids arbitrary conversion in a trace', preserveObjectFailure);

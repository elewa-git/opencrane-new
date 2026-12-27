/** @file Verify request isolation and the lifetime of active trace identifiers. */
import { setTimeout as delay } from 'node:timers/promises';
import { context, trace, type Span } from '@opentelemetry/api';
import { AsyncHooksContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { assert, describe, it } from 'vitest';

import { contextMixin, getContext, runWithContext } from '../src/context.ts';

/** Check that work outside a request contributes no extra fields. */
function checkEmptyScope()
{
  assert.isUndefined(getContext());
  assert.deepEqual(contextMixin(), {});
}

/** Compare the request data with the separate field names expected on a log line. */
function checkActiveRequest()
{
  const request = { requestId: 'req_1', extra: { handler: 'settle-budget' } };
  const fields = { handler: 'settle-budget', request_id: 'req_1' };
  assert.deepEqual(getContext(), request);
  assert.deepEqual(contextMixin(), fields);
}

/** Check that the scope is gone after work returns to its caller. */
function checkRequestLifetime()
{
  const request = { requestId: 'req_1', extra: { handler: 'settle-budget' } };
  runWithContext(request, checkActiveRequest);
  assert.isUndefined(getContext());
}

/** Read the active request on both sides of a timer callback. */
async function observeRequest()
{
  const before = getContext()?.requestId;
  await delay(0);
  const after = getContext()?.requestId;
  return [before, after];
}

/** Wait outside the request for the work it scheduled to finish. */
async function checkAsyncWork()
{
  const request = { requestId: 'req_2' };
  const seen = await runWithContext(request, observeRequest);
  assert.deepEqual(seen, ['req_2', 'req_2']);
}

/** Check the format of the identifiers while the test span is active. */
function checkSpanFields(span: Span)
{
  try
  {
    const fields = contextMixin();
    const identifier = fields['trace_id'];
    assert(typeof identifier === 'string');
    assert.match(identifier, /^[a-f0-9]{32}$/u);
    assert.isString(fields['span_id']);
  }
  finally
  {
    span.end();
  }
}

/** Give the tracer a real context manager so it can expose the current span. */
async function checkTraceLifetime()
{
  const contextManager = new AsyncHooksContextManager();
  contextManager.enable();
  context.setGlobalContextManager(contextManager);
  const exporter = new InMemorySpanExporter();
  const spanProcessors = [new SimpleSpanProcessor(exporter)];
  const settings = { spanProcessors };
  const provider = new BasicTracerProvider(settings);
  trace.setGlobalTracerProvider(provider);
  try
  {
    const tracer = trace.getTracer('test');
    tracer.startActiveSpan('unit-test-span', checkSpanFields);
    const fields = contextMixin();
    assert.isUndefined(fields['trace_id']);
    assert.isUndefined(fields['span_id']);
  }
  finally
  {
    trace.disable();
    context.disable();
    contextManager.disable();
    await provider.shutdown();
  }
}

/** Exercise the scope seen by a logger with and without tracing. */
function contextCases()
{
  it('returns undefined outside any runWithContext scope', checkEmptyScope);
  it(
    'makes the seeded context visible to code running inside the scope, and gone again after it',
    checkRequestLifetime,
  );
  it(
    'keeps the context across an await, including inside work started after the call that set it up returns control',
    checkAsyncWork,
  );
  it(
    'adds trace_id and span_id to the mixin while a span is active, and drops them once it ends',
    checkTraceLifetime,
  );
}

describe('context', contextCases);

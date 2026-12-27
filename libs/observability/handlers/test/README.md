# Handler recording tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Event handler logs and traces](../README.md) › Handler recording tests

**Processing a saved event**

Run a sample attempt → **Compare its log and trace** → Repeat with tracing off

These tests check that the service log and the trace tell the same story about one piece of
work. They cover success, retries, failure details, nested context and two overlapping
requests. A failure could mean an operator sees the wrong request, event or trace
identifier, or loses the outcome when tracing is off.

## What it is responsible for

Cover successful attempts, retries, failure details, nested context
and the outcome when tracing is off. Run two overlapping requests through
one logger. Each line must keep the correct request, event and trace ids.

## Main files

Both workers use the same [sample attempt](attempt.ts).
[Tracing tests](handler-log.test.ts) compare the recorded spans and log lines.
[Inactive tracer tests](handler-log-no-span.test.ts) run separately so the
registered provider cannot change their results.

## How it connects

The tests capture real logger output and keep trace records in memory, so they need no
collector.

The [handler](../src/handler-log.ts) uses the
[recording logger](../../main/test/recording-logger.ts) to capture real output.
The OpenTelemetry SDK records spans in memory without a collector.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/observability/handlers/test`
from the root. Keep test file isolation enabled.

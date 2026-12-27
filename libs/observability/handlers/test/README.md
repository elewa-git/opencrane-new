# Handler recording tests

Check what appears in the service log and the trace for the same work.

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

The [handler](../src/handler-log.ts) uses the
[recording logger](../../main/test/recording-logger.ts) to capture real output.
The OpenTelemetry SDK records spans in memory without a collector.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/observability/handlers/test`
from the root. Keep test file isolation enabled.

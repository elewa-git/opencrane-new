# Request context tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Request context for service logs](../README.md) › Request context tests

**Tracing a request through a service**

Set the request details → **Check them during the work** → Confirm they clear afterwards

These tests check which request and trace identifiers are visible while work runs and after
it finishes. They cover an empty context, a single request, asynchronous work and a real
active span. A failure would mean that log entries could lose their request details or show
details from work that has already ended.

## What it is responsible for

Verify the empty context, a single request, asynchronous work and a real
active span. Release the provider and context manager afterwards.

## Main files

[Context examples](context.test.ts) use a local OpenTelemetry provider.

## How it connects

The examples call the context functions directly, while the handler tests check two
overlapping requests through one logger.

These examples check the [context functions](../src/README.md) directly.
The [handler tests](../../handlers/test/README.md) use one logger for
two overlapping requests and verify each resulting log entry.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/observability/context/test`
from the root. No external trace collector is required.

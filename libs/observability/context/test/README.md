# Request context tests

Check the request and trace identifiers visible while work runs and after
it finishes.

## What it is responsible for

Verify the empty context, a single request, asynchronous work and a real
active span. Release the provider and context manager afterwards.

## Main files

[Context examples](context.test.ts) use a local OpenTelemetry provider.

## How it connects

These examples check the [context functions](../src/README.md) directly.
The [handler tests](../../handlers/test/README.md) use one logger for
two overlapping requests and verify each resulting log entry.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/observability/context/test`
from the root. No external trace collector is required.

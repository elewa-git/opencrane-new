# Logging and tracing implementation

A request can cross several services. These modules help operators trace its progress while keeping
credentials and private fields out of logs.

## What it is responsible for

Carry request context across asynchronous work, clean log fields before output and set up optional
tracing.

## Main files

- [`context.ts`](context.ts) keeps request details together while work is running.
- [`handler-log.ts`](handler-log.ts) links a handler's log lines to its trace and rethrows
  the original error so the worker can decide whether to try again.
- [`logger.ts`](logger.ts) creates the shared logger.
- [`sanitize.ts`](sanitize.ts) checks causes before logging and removes private
  fields from complete log lines.
  [`sanitize.types.ts`](sanitize.types.ts) describes the nested data that the logger can write.
- [`redact.ts`](redact.ts) masks private parts of web addresses.
- [`telemetry.ts`](telemetry.ts) sets up tracing and reports failed flushes to the service.
  [`telemetry.types.ts`](telemetry.types.ts) describes the options and failure callback.

## How it connects

The [server](../../../../apps/server/README.md) and [workers](../../../../apps/ops/README.md) choose
which operations to record. Keep application decisions and the handling of errors with those
callers.

See the [observability guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/observability/main
```

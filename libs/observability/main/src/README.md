# Logging and tracing implementation

A request can cross several services. These modules help operators trace its progress while keeping
credentials and private fields out of logs.

## What it is responsible for

Carry request context across asynchronous work, clean log fields before output and attach
trace details when the host enables tracing.

## Main files

- [Request context](../../context/src/README.md) supplies the active request and span details.
- [`logger.ts`](logger.ts) creates the shared logger.
  [Service logger](service-logger.types.ts) describes the logger,
  its destination and the settings a caller can supply.
- [Sanitisation](../../sanitisation/src/README.md) checks causes and removes private
  fields from complete log lines.
  [Log fields](../../redaction/src/sanitize.types.ts) describe the nested data.
  [Redaction](../../redaction/src/README.md) identifies private values and masks
  sensitive parts of web addresses.

## How it connects

The [server](../../../../apps/server/README.md) and [workers](../../../../apps/ops/README.md) choose
which operations to record. Keep application decisions and the handling of errors with those
callers. [Handler recording](../../handlers/src/README.md) adds the event
details for one attempt to that context.

See the [observability guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/observability/main
```

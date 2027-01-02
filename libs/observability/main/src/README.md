# Writing a service log line

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Service logger](../README.md) › Writing a service log line

**Investigating a service problem**

Collect the request details → **Check the complete line** → Write to the chosen destination

One request can cross several services, and operators need to follow it through their logs.
This code builds the shared logger that adds the active request details and removes private
fields before each line is written.

## What it is responsible for

Configure Pino to add the active request details and apply the final line
check before writing to the chosen destination.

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

Server and the workers choose which operations to record, and handler recording adds the
event details for each attempt.

The [server](../../../../apps/server/README.md) and [workers](../../../../apps/ops/README.md) choose
which operations to record. Keep application decisions and the handling of errors with those
callers. [Handler recording](../../handlers/src/README.md) adds the event
details for one attempt to that context.

See the [observability guide](../README.md) for the wider context.

### Business logic

- Application decisions and error handling stay with the calling service.
- Error causes and complete lines are both checked for private fields.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/observability/main
```

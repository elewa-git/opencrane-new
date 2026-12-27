# Keeping the active request

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Request context for service logs](../README.md) › Keeping the active request

**Tracing a request through a service**

Start work in a scope → **Look up the active request** → Prepare the log fields

Several jobs can be running when a service writes a log line. This code remembers which
request each job belongs to, so the line carries the right identifiers.

## What it is responsible for

Store the context for work started in one call. Read trace identifiers
from a valid active span when preparing a log entry.

## Main files

[Request context](context.ts) owns the process-local storage.
[Context fields](context.types.ts) describe the optional details.

## How it connects

The handler recorder opens the scope and the logger reads from it, which works only when
both import the same copy of this code.

The [handler recorder](../../handlers/src/handler-log.ts) places work in
a scope. The [logger](../../main/src/logger.ts) reads it. Both must import
the same owner. The host decides whether to enable OpenTelemetry.

### Business logic

```mermaid
flowchart TD
  decision{"Is the active span valid?"} -->|Yes| yesPath["Include its trace identifiers"]
  decision -->|No| noPath["Leave trace identifiers out"]
```

- Trace identifiers come only from a valid active span.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-context`
from the root. See the [tests](../test/README.md).

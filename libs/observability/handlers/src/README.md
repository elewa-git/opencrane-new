# Handler attempt recording

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Event handler logs and traces](../README.md) › Handler attempt recording

**Processing a saved event**

Receive the event and its work → **Time and record the attempt** → Return the result or failure

When a handler fails, an operator needs to know which event it was working on and how long
it ran. This code records those details around the handler's work, including when the work
fails.

## What it is responsible for

Apply the request context, time the supplied operation and finish the
trace span even if the operation fails.

## Main files

[The recorder](handler-log.ts) wraps the caller’s operation.
[Attempt fields](handler-log.types.ts) identify the job and event.

## How it connects

The queue and projection runner supply the logger and the work, and the shared logger checks
the final output.

The [queue](../../../handlers/queue/src/queue.ts) and
[projection runner](../../../projections/main/src/runner.ts) supply the logger
and work. The [shared logger](../../main/src/README.md) checks the final output.
[Redaction](../../redaction/src/README.md) supplies the marker used in traces.
No listener, exporter or worker starts here.

### Business logic

```mermaid
flowchart TD
  decision{"Did the operation fail?"} -->|Yes| yesPath["Record the failure and finish the span"]
  decision -->|No| noPath["Record success and finish the span"]
```

- The trace timing is closed even if the operation fails.
- This code starts no listener, exporter or worker of its own.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-handlers`
from the root and check the [examples](../test/README.md).

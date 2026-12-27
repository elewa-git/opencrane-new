# Handler attempt recording

Record the work done for one event, including a failed attempt.

## What it is responsible for

Apply the request context, time the supplied operation and finish the
trace span even if the operation fails.

## Main files

[The recorder](handler-log.ts) wraps the caller’s operation.
[Attempt fields](handler-log.types.ts) identify the job and event.

## How it connects

The [queue](../../../handlers/main/src/queue.ts) and
[projection runner](../../../projections/main/src/runner.ts) supply the logger
and work. The [shared logger](../../main/src/README.md) checks the final output.
[Redaction](../../redaction/src/README.md) supplies the marker used in traces.
No listener, exporter or worker starts here.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-handlers`
from the root and check the [examples](../test/README.md).

# Keeping the active request

Let a service read the right identifiers even while several jobs are running.

## What it is responsible for

Store the context for work started in one call. Read trace identifiers
from a valid active span when preparing a log entry.

## Main files

[Request context](context.ts) owns the process-local storage.
[Context fields](context.types.ts) describe the optional details.

## How it connects

The [handler recorder](../../handlers/src/handler-log.ts) places work in
a scope. The [logger](../../main/src/logger.ts) reads it. Both must import
the same owner. The host decides whether to enable OpenTelemetry.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-context`
from the root. See the [tests](../test/README.md).

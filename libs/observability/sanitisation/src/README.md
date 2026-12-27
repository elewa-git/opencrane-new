# Checking causes and log lines

Keep private details out of service logs even when a library supplies an
error that contains its own nested data.

## What it is responsible for

Validate values one level at a time, check database errors, limit how far
to follow nested data and replace lines that cannot be checked.

## Main files

[The sanitiser](sanitize.ts) exposes the cause checks, a field filter and
the final line check. The line check handles every serialised record.

## How it connects

The [logger](../../main/src/logger.ts) sends a finished line here.
Zod checks each value. [Redaction](../../redaction/src/README.md) decides
which names and parts of addresses to hide.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-sanitisation`
from the root. See the [examples](../test/README.md).

# Checking causes and log lines

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Safe service log output](../README.md) › Checking causes and log lines

**Keeping private data out of logs**

Receive a cause or finished line → **Check each nested value** → Return the checked result

An error from a library can carry its own nested data, including private details. This code
checks those values one level at a time and cleans the finished log line before it is
written.

## What it is responsible for

Validate values one level at a time, check database errors, limit how far
to follow nested data and replace lines that cannot be checked.

## Main files

[The sanitiser](sanitize.ts) exposes the cause checks, a field filter and
the final line check. The line check handles every serialised record.

## How it connects

The logger sends every finished line here, and the redaction rules decide which names and
parts of addresses to hide.

The [logger](../../main/src/logger.ts) sends a finished line here.
Zod checks each value. [Redaction](../../redaction/src/README.md) decides
which names and parts of addresses to hide.

### Business logic

```mermaid
flowchart TD
  decision{"Can the line be checked?"} -->|Yes| yesPath["Return the cleaned line"]
  decision -->|No| noPath["Return a replacement line"]
```

- A depth limit controls how far nested data is followed.
- A checked cause may still contain secrets, so it must go only to the shared logger.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-sanitisation`
from the root. See the [examples](../test/README.md).

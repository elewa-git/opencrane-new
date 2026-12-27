# Checking the service logger

These checks catch accidental disclosure in log output and missing context when work crosses an
asynchronous boundary.

## What it is responsible for

Check the messages written at each level, the active request details
and which fields survive serialisation and redaction.

## Main files

- [`logger.test.ts`](logger.test.ts) checks log levels, request details and the final output.
- [The log fixture](../../../../tests/fixtures/logging/README.md) keeps the exact output
  and checks that each non-empty line contains a JSON object.
- [`recording-logger.ts`](recording-logger.ts) sends the shared logger's output to memory.
- [`cause.test.ts`](cause.test.ts) checks error details and redaction of nested causes.
- [Sanitisation tests](../../sanitisation/test/README.md) cover headers, nested fields and malformed log lines.
- [Context tests](../../context/test/README.md) check how request details reach the logger.

## How it connects

These checks exercise the [implementation](../src/README.md).
[Redaction examples](../../redaction/test/README.md) check field names and paths
before the logger puts them into a record.
The [handler tests](../../handlers/test/README.md) also use the recording logger
through `@opencrane/observability/testing/recording-logger`. The [worker
tests](../../../handlers/main/test/README.md) cover the job itself.

See the [observability guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/observability/main/test
```

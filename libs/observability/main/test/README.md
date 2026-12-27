# Checking the service logger

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Service logger](../README.md) › Checking the service logger

**Investigating a service problem**

Write sample log messages → **Capture the exact output** → Check what was kept or hidden

These tests read the log lines a service would really produce. They check log levels,
request details, nested error causes and which fields stay readable after filtering. A
failure could mean that private information reaches the logs, or that a message loses its
request identifier when work pauses and resumes.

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

The handler tests reuse the in-memory recording logger from this folder, while the worker
tests cover the jobs themselves.

These checks exercise the [implementation](../src/README.md).
[Redaction examples](../../redaction/test/README.md) check field names and paths
before the logger puts them into a record.
The [handler tests](../../handlers/test/README.md) also use the recording logger
through `@opencrane/observability/testing/recording-logger`. The [worker
tests](../../../../tests/integration/handlers/README.md) cover the job itself.

See the [observability guide](../README.md) for the wider context.

<details>
<summary>Technical details</summary>

These checks catch accidental disclosure in log output and missing context when work crosses an
asynchronous boundary.

</details>

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/observability/main/test
```

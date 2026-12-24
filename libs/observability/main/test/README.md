# Logging and tracing tests

These checks catch accidental disclosure in log output and missing context when work crosses an
asynchronous boundary.

## What it is responsible for

Verify nested fields, URLs and complete output lines. Check logging with and without an active
trace.

## Main files

- [`memory-sink.ts`](memory-sink.ts) keeps the exact output for tests that check for leaks.
  [`record.ts`](record.ts) checks that each non-empty line contains a JSON object.
- [`recording-logger.ts`](recording-logger.ts) sends the shared logger's output to memory.
- [`cause.test.ts`](cause.test.ts) checks error details and redaction of nested causes.
- [`sanitize.test.ts`](sanitize.test.ts) covers headers, nested fields and malformed log lines.
- [`context.test.ts`](context.test.ts) checks how request context travels.
- [`handler-log.test.ts`](handler-log.test.ts) compares the real logger output with the
  recorded trace and checks which failure goes back to the caller.
- [`handler-log-no-span.test.ts`](handler-log-no-span.test.ts) covers a handler with no active trace.

## How it connects

These checks exercise the [implementation](../src/README.md). The [worker
tests](../../../handlers/main/test/README.md) cover the job itself.

See the [observability guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/observability/main/test/sanitize.test.ts
```

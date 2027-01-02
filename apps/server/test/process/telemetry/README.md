# Telemetry on shutdown

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server lifetime](../README.md) › Telemetry on shutdown

**Shutting down Server**

Operator stops Server → **Attempt the final trace upload** → Log the failure and close

Server sends its final activity traces while shutting down, and the service that collects
them may be unavailable. These tests make that last upload fail and check that Server still
closes and reports the problem. A failure could mean that Server hangs, that the operator
loses the original error or that unsupported details appear in the log without redaction.

## What it is responsible for

Replace the telemetry client with a local one that fails on the final upload.
Check the server closes and its error log includes the connection failure.
Keep those replacements local to this test file.

## Main files

[Collector checks](telemetry.test.ts) verify the service settings and how a failed flush is reported.
[Shutdown checks](telemetry-shutdown.test.ts) confirm that the log keeps the
original error and stack or plain rejection text. An unsupported cause stays redacted.
The listener closes after each failure.

## How it connects

As Server closes, its tracing code reports the failed upload, and shared logging code checks
the error before it is recorded.

[Server](../../../src/server.ts) runs its shutdown hooks.
The [tracing adapter](../../../src/telemetry/README.md) reports the collector failure.
[Observability](../../../../../libs/observability/README.md) checks the error before logging.

## How to run or test it

Run from the repository root. This check needs no external trace collector.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/telemetry
```

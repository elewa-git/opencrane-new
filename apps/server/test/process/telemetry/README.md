# Telemetry on shutdown

Check that Server can close cleanly when the trace collector is unavailable.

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

[Server](../../../src/server.ts) runs its shutdown hooks.
The [tracing adapter](../../../src/telemetry/README.md) reports the collector failure.
[Observability](../../../../../libs/observability/README.md) checks the error before logging.

## How to run or test it

Run from the repository root. This check needs no external trace collector.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/telemetry
```

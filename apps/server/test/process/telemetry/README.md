# Telemetry on shutdown

Check that Server can close cleanly when the trace collector is unavailable.

## What it is responsible for

Replace the telemetry client with a local one that fails on the final upload.
Check the server closes and its error log includes the connection failure.
Keep those replacements local to this test file.

## Main files

[Shutdown check](telemetry-shutdown.test.ts) collects the server logs and validates
the error level and message.

## How it connects

[Server](../../../src/server.ts) runs its shutdown hooks.
[Observability](../../../../../libs/observability/README.md) handles the collector
error and writes the structured log.

## How to run or test it

Run from the repository root. This check needs no external trace collector.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/telemetry
```

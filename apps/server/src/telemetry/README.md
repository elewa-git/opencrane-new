# Server tracing

Send timing records to the configured collector and flush them when Server shuts down.

## What it is responsible for

Start one OpenTelemetry SDK when tracing is enabled. Keep a reference to that SDK so a
second startup cannot install another one. Report failures from the final upload to Server.

## Main files

- [Telemetry](telemetry.ts) selects the collector and stops the running SDK.
- [Options](telemetry.types.ts) describe the service identity and how to report an error.

## How it connects

[Server startup](../main.ts) starts tracing when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
[Shutdown](../runtime/shutdown.ts) waits for the final upload. The
[logging library](../../../../libs/observability/README.md) checks errors before they reach the log.

## How to run or test it

Run the [collector and shutdown checks](../../test/process/telemetry/README.md) from the root.

```sh
nice -n 10 npx vitest run apps/server/test/process/telemetry
```

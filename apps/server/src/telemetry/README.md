# Server tracing

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Server tracing

**Finding out why a request is slow**

Start the server → **Send timing records** → Review them in the collector

When a request is slow, timing records help show where the time went. This part sends those
records to the collector chosen for the installation. It also uploads any remaining records
when the server shuts down.

## What it is responsible for

Start one OpenTelemetry SDK when tracing is enabled. Keep a reference to that SDK so a
second startup cannot install another one. Report failures from the final upload to Server.

## Main files

- [Telemetry](telemetry.ts) selects the collector and stops the running SDK.
- [Options](telemetry.types.ts) describe the service identity and how to report an error.

## How it connects

Server startup turns tracing on when a collector is configured, and shutdown waits for the
final upload.

[Server startup](../main.ts) starts tracing when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
[Shutdown](../runtime/shutdown.ts) waits for the final upload. The
[logging library](../../../../libs/observability/README.md) checks errors before they reach the log.

### Business logic

```mermaid
flowchart TD
  decision{"Collector configured?"} -->|Yes| yesPath["Send timing records"]
  decision -->|No| noPath["Tracing stays off"]
```

- Only one tracing service can run, even if startup is attempted twice.
- A failed final upload is reported to Server.

## How to run or test it

Run the [collector and shutdown checks](../../test/process/telemetry/README.md) from the root.

```sh
nice -n 10 npx vitest run apps/server/test/process/telemetry
```

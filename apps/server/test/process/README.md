# Server lifetime

Observe Server from its first log line until the last socket closes.

## What it is responsible for

Check startup dependencies, log redaction and graceful shutdown using disposable service
processes.

## Main files

- [Server startup](startup/README.md) checks the public routes and log output from a running process.
- [Telemetry](telemetry/README.md) checks that a failed trace upload cannot prevent shutdown.
- [dev-private-services.test.ts](dev-private-services.test.ts)
- [dispatcher-status.test.ts](dispatcher-status.test.ts)
- [duplicate-window.test.ts](duplicate-window.test.ts)
- [shutdown.test.ts](shutdown.test.ts)
- [logging.test.ts](logging.test.ts)

## How it connects

[Process fixtures](../support/process/README.md) launch disposable processes and control
failure points during shutdown.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process
```

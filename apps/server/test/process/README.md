# Server lifetime

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Server lifetime

**Running Server safely**

Start Server and its dependencies → **Handle requests and write logs** → Close the last connection

Operators need Server to start with the right dependencies, keep secrets out of its logs and
finish cleanly when it stops. These tests watch it from the first log line until the last
socket closes. A failure could mean that Server starts without something it needs, exposes
private details or hangs during shutdown.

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

Process fixtures launch disposable copies of the services and create failures at chosen
points, so each test can observe how Server responds.

[Process fixtures](../support/process/README.md) launch disposable processes and control
failure points during shutdown.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process
```

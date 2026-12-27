# Server logging and shutdown

Record requests without private data and let active connections finish when Server stops.

## What it is responsible for

Fastify sends request details to the logger. Keep the method, path, host
and remote port. Remove query strings before writing any log entry.

On the first signal, close each WebSocket and let HTTP requests finish
within the configured grace period. Run cleanup once. A missed deadline,
a second signal or failed cleanup makes the process exit with an error.

## Main files

- [Request logging](logging.ts) configures the logger used by [Server](../server.ts).
- [Shutdown](shutdown.ts) listens for signals and drains the HTTP and WebSocket servers.

## How it connects

[Server startup](../main.ts) supplies the two servers, the grace period and
the cleanup function. [Redaction](../../../../libs/observability/redaction/README.md)
removes private details from the request address. The
[logger](../../../../libs/observability/main/README.md) checks the complete record.
[Telemetry](../telemetry/README.md) flushes pending traces during shutdown.

## How to run or test it

With the [test services](../../test/README.md) available, run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/logging.test.ts apps/server/test/process/shutdown.test.ts
```

# Observability

For people, read [README.md](README.md) first.

This package writes structured logs with request details for Node services.
Server, background workers, event handlers and projections use the logger.
Only Server starts tracing. Business history stays in the event store.
A collector can miss traces if the service shuts down before export.

## Public contract and usage

Import `createLogger` from [the logger](src/logger.ts) at `@opencrane/observability`.
This lets a listener write diagnostics without starting the tracing service.
Run the example from the repository root.

```sh
node --experimental-strip-types --input-type=module -e "import { createLogger } from '@opencrane/observability'; createLogger('example').info({operation: 'startup'}, 'ready')"
```

The package root loads only the logger and its dependencies. Import the
[request context](../context/README.robot.md) from `@opencrane/observability-context` and
the [handler recorder](../handlers/README.robot.md) from `@opencrane/observability-handlers`.
[Server](../../../apps/server/src/telemetry/README.md) owns the trace exporter and its shutdown.
Import `Logger`, `LogDestination` and `CreateLoggerOptions` from
`@opencrane/observability/service-logger.types`. A caller supplying the
destination or accepting a logger needs no runtime import of Pino.
Use `@opencrane/observability-sanitisation` for causes and
[`@opencrane/observability-redaction`](../redaction/README.robot.md) for web addresses.

Tests import [`memorySink`](../../../tests/fixtures/logging/README.robot.md)
from `@opencrane/logging-fixture`. It collects the
actual log bytes. Use `text()` to check the complete output for leaks. Use
`lines()` to read the log fields. It ignores empty lines, keeps special keys such
as `__proto__` and rejects malformed JSON, arrays and scalars at the root.

Tests can also import `recordingLogger` from
`@opencrane/observability/testing/recording-logger` to connect the service
logger to that sink. The [handler tests](../handlers/test/README.md) use it
to check the exact output. Production code imports neither fixture.

## Service settings

The logger writes one JSON line per record. Set `level` in `CreateLoggerOptions`
to override `LOG_LEVEL` for a single logger. When neither supplies a value,
use `info`. The default destination writes synchronously to standard output.
Supply `destination` to direct the checked lines elsewhere. Custom
`serializers` run before the final check on the complete line.

Use `runWithContext` for safe identifiers and `runHandler` to log each attempt.
The caller decides how long to retry and what to do with a repeated delivery.
Keep personal content out of logs.

[Handler failure recording](../handlers/README.robot.md#output) preserves
the original cause and passes checked fields to the service logger.

Use the [sanitisation contract](../sanitisation/README.robot.md) to choose
between `logCauseSchema` and `serviceLogCause`. Both preserve the original
Error for Pino. The logger always applies `sanitizeLogLine` to complete
records, including child bindings. A checked cause may still contain
private data. Only the finished log line has had sensitive fields removed.

## Verification and dependencies

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/observability tests/fixtures/logging/test
nice -n 10 npm run typecheck -w libs/observability/main
```

Tests cover nested credential redaction and removal of whole query strings.
[Context tests](../context/test/README.md) check which request and span
identifiers the logger receives. The [handler tests](../handlers/test/README.md)
check success, failure and two concurrent requests using the same logger.

Pino writes the log entries. Zod validates their fields. Request context
reads the active span through the OpenTelemetry API. Only Server starts
the SDK and OTLP exporter. Tests use local recorders and disposable
providers without a live collector. Restarts lose buffered diagnostics.
Event replay and business recovery belong elsewhere.
See the [architecture and plan](../../../plan.md) and [engineering standard](../../../docs/process/standards.md).

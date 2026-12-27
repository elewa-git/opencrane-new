# Observability

For people, read [README.md](README.md) first.

This package supplies structured logs and request context for Node services.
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
[request context](src/context.ts) from `@opencrane/observability/context` and
the [handler recorder](../handlers/README.robot.md) from `@opencrane/observability-handlers`.
[Server](../../../apps/server/src/telemetry/README.md) owns the trace exporter and its shutdown.
Use `@opencrane/observability/service-logger.types` for the `Logger` returned by
`createLogger`. Modules that only accept a logger need no runtime import.
Use `@opencrane/observability/logger.types` for log destinations,
`@opencrane/observability/sanitize` for causes and
`@opencrane/observability/redact` for web addresses.

Tests import `memorySink` from `@opencrane/observability/testing`. It collects the
actual log bytes. Use `text()` to check the complete output for leaks. Use
`lines()` to read the log fields. It ignores empty lines, keeps special keys such
as `__proto__` and rejects malformed JSON, arrays and scalars at the root.

Tests can also import `recordingLogger` from
`@opencrane/observability/testing/recording-logger` to connect the service
logger to that sink. The [handler tests](../handlers/test/README.md) use it
to check the exact output. Production code imports neither fixture.

Service logs use JSON. `LOG_LEVEL` defaults to `info`.
Use `runWithContext` for safe identifiers and `runHandler` to log each attempt.
The caller decides how long to retry and what to do with a repeated delivery.
Keep personal content out of logs.

[Handler failure recording](../handlers/README.robot.md#output) preserves
the original cause and passes checked fields to the service logger.

Pass plain [log fields](src/sanitize.types.ts) to `sanitizeLogFields`. The copy
keeps nested arrays and objects. The logger can omit undefined fields before
writing JSON. Check the values at each level with Zod. An object at depth 12
is replaced with `[Truncated]`, with the root at depth zero. An unsupported
value such as a symbol causes a single redaction marker for the whole record.
The logger redacts sensitive field names and drops entire URL queries and fragments
after serialisation, including child bindings and Error properties. Text following
a query is dropped too; Fastify route messages retain their fixed `not found` suffix.
Conversation history paths mask the conversation id. Organisation history detail
paths mask the audit id. Member change paths mask both the member id and command
id, including role and removal changes. PostgreSQL errors retain their SQLSTATE code and a fixed safe message. Their
message, stack, detail and context can quote private values, so none is emitted.
Use [logCauseSchema](src/sanitize.ts) for a caught error or other rejected value
before passing it to the shared logger as `err`. The check keeps the original
Error instance for Pino to record its type, message and stack. It also preserves
ordinary values and replaces unsupported causes, such as symbols, with the
redaction marker. Only the final log line has sensitive fields and URL queries
removed. Never send the intermediate value to a client or write it elsewhere.
Redaction is not permission to log secrets.
An invalid log line is replaced with a fixed error record instead of being emitted raw.

Use `serviceLogCause.parse(cause)` when passing a rejection directly to the
service logger's `err` field. Keep Pino's original output for non-JSON values.
Pino omits a function or symbol and writes a big integer as a number, which can
lose precision. As with `logCauseSchema`, only the final line is redacted.

## Verification and dependencies

```sh
npm test -- libs/observability
npm run typecheck -w libs/observability/main
```

Tests cover nested credential redaction, whole-query removal, context isolation
and span identifiers. [Handler tests](../handlers/test/README.md) cover success and failure.
The tests use a local recorder. They do not check delivery to a live collector.
The shared modules use Pino, Zod and the OpenTelemetry API. Only Server imports
the SDK and OTLP exporter. Tests may inject disposable providers.
This package owns process-local context only. Restart loses buffered diagnostics;
event replay and business recovery belong elsewhere.
See the [architecture and plan](../../../plan.md) and [engineering standard](../../../docs/process/standards.md).

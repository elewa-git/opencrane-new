# Observability

For people, read [README.md](README.md) first.

This package supplies structured logs, async context and manual handler spans for
Node services. The server, background workers, event handlers and projections use it
for logs. Only the server starts tracing. It does not store business truth
or guarantee delivery to a collector.

## Public contract and usage

Import `createLogger` from [the logger](src/logger.ts) at `@opencrane/observability`.
This lets a listener write diagnostics without starting the tracing service.
From the repository root:

```sh
node --experimental-strip-types --input-type=module -e "import { createLogger } from '@opencrane/observability'; createLogger('example').info({operation: 'startup'}, 'ready')"
```

The package root loads only the logger and its dependencies. Import the
[request context](src/context.ts) from `@opencrane/observability/context` and
the [handler wrapper](src/handler-log.ts) from `@opencrane/observability/handler-log`.
Only the application that exports traces needs `@opencrane/observability/telemetry`.
Use `@opencrane/observability/logger.types` for log destinations,
`@opencrane/observability/sanitize` for causes and
`@opencrane/observability/redact` for web addresses.

Tests import `memorySink` from `@opencrane/observability/testing`. It collects the
actual log bytes. Use `text()` to check the complete output for leaks. Use
`lines()` to read the log fields. It ignores empty lines, keeps special keys such
as `__proto__` and rejects malformed JSON, arrays and scalars at the root.

This emits a JSON log line. `LOG_LEVEL` defaults to `info`.
Use `runWithContext` for safe request/entity identifiers, and `runHandler` to record
handler start, completion or failure and duration. Handler failures are rethrown.
Callers own retry deadlines and duplicate-delivery behaviour. Never log personal content.

The handler passes `logCauseSchema` output to the logger and keeps the original
failure for the caller. The span records the original Error. A plain rejected
object may define its own conversion to text, so the span records `[Redacted]`
for that cause. Structured fields remain available to the logger's redaction
rules. The handler records fixed fields even without a collector and omits
the all-zero trace id of an inactive tracer.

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

`startTelemetry` defaults to disabled unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
It creates manual OTLP/HTTP spans; there is no automatic request instrumentation.
Call `shutdownTelemetry` on shutdown and supply an error callback to report failed flushes.
The callback receives the result of `logCauseSchema`. Keep original errors for
the logger and redact unsupported causes. If the callback throws, shutdown rejects
with the callback's error. Without a callback the wrapper ignores a failed flush.

## Verification and dependencies

```sh
npm test -- libs/observability
npm run typecheck -w libs/observability/main
```

Tests cover nested credential redaction and whole-query removal, context isolation, span identifiers,
handler success/failure and telemetry shutdown. No live collector is qualified here.
Runtime dependencies are pino and OpenTelemetry API, Node SDK and OTLP exporter.
Only the telemetry adapter imports the SDK/exporter; tests may inject disposable providers.
This package owns process-local context only. Restart loses buffered diagnostics;
event replay and business recovery belong elsewhere.
See the [architecture and plan](../../../plan.md) and [engineering standard](../../../docs/process/standards.md).

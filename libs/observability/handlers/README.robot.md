# Event handler diagnostics

## Calling contract

Import `runHandler` from `@opencrane/observability-handlers` and `HandlerRun`
from `@opencrane/observability-handlers/types`. Supply the host logger, a
handler name, event id, type, stream, attempt number starting at one and a
function returning a promise. That function runs once inside the trace span
and the [request context](../context/src/context.ts) from
`@opencrane/observability-context`. A nested attempt inherits
outer fields and replaces matching keys with its own values.

Callers choose whether an event may be identified in a log. The
[queue](../../handlers/main/README.robot.md) excludes certain private jobs.
The [projection runner](../../projections/main/README.robot.md) includes
preparation and commit. Neither runner delegates retries or writes to this
package.

## Output

`handler.started` precedes the work. `handler.completed` or `handler.failed`
records the outcome. Each line includes `handler`, `event_id`, `event_type`,
`stream` and `attempt`. The outcome includes `duration_ms` rounded to whole
milliseconds. A valid trace adds `trace_id`. With no tracer, omit the
all-zero id. The trace scope stays `@opencrane/observability`.

Pass [`logCauseSchema`](../sanitisation/README.robot.md) output
to the [service logger](../main/README.robot.md)
as `err`. Record the original Error in the span. Use the [redaction marker](../redaction/README.robot.md) `[Redacted]`
for a plain object to avoid invoking custom conversions. The span ends on success and
failure. Rethrow the original rejection unchanged, even for a non-Error.
Keep confidential values out of messages and identifiers.

## Dependencies and checks

Use the OpenTelemetry API in production. Only the host sets up an exporter.
The tests use an in-memory SDK provider and the shared
[recording logger](../main/test/recording-logger.ts). Keep the
[inactive tracer check](test/handler-log-no-span.test.ts) in its own worker.
Run the [queue retry](../../../tests/integration/handlers/queue/test/runtime.test.ts) and
[projection checks](../../projections/memory/facts/test/preparation.test.ts)
with an isolated PostgreSQL database.

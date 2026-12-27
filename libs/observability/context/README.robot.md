# Request context contract

## One owner per process

Import `runWithContext`, `getContext` and `contextMixin` from
`@opencrane/observability-context`. The [logger](../main/src/logger.ts) and
[handler recorder](../handlers/src/handler-log.ts) must resolve the same
module. A second `AsyncLocalStorage` instance would lose the parent request
when the logger reads a handler’s details.

`runWithContext` takes a `LogContext` and a callback. It returns the callback’s
result, including its promise for asynchronous work. `getContext` returns the
current details or `undefined` outside a scope. Work started in a scope keeps
its context across `await`. Callers decide which outer fields to carry into
a nested scope.

## Log fields

Import `LogContext` from `@opencrane/observability-context/types`. Both
`requestId` and `extra` are optional. The latter uses the
[redaction field types](../redaction/src/sanitize.types.ts). Keep sensitive
values out of the context. The shared logger checks the complete record
before output.

`contextMixin` copies extra fields and adds `request_id` when supplied.
A valid active OpenTelemetry span supplies `trace_id` and `span_id`.
These fields override matching extra fields. Without the corresponding
source, existing extra fields stay in place. The host owns the provider,
exporter and shutdown. This package never starts them.

## Verification

The [context tests](test/README.md) use an in-memory provider and release
it after the test. The [concurrency test](../handlers/test/handler-log.test.ts)
checks six log lines from two overlapping requests on the same logger.
The [logger tests](../main/test/logger.test.ts) check the written fields.

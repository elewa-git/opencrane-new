# Request context for service logs

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Observability](../README.md) › Request context for service logs

**Tracing a request through a service**

Accept a request → **Keep its details with the work** → Write matching log entries

## What this is

A service often handles several requests at once, and one may pause while it waits for a
database. When that work resumes, its log entries must still name the original request. This
library keeps the request and trace details with the work they belong to.

## Where it fits

The handler recorder places work inside a context, and the shared logger reads that context
each time it writes a line.

The [handler recorder](../handlers/README.md) and the
[shared logger](../main/README.md) use the same [Observability](../README.md)
library inside each Node process. Node’s `AsyncLocalStorage` keeps data
with the work started inside one call. The OpenTelemetry API supplies the
active trace when the host enables tracing.

```mermaid
flowchart LR
  attempts["Handler attempts"] -.-> context["Request context"]
  logger["Service logger"] -.-> context
  context -.-> storage["Node<br/>AsyncLocalStorage"]
  context -.-> traces["OpenTelemetry API<br/>active span"]
  context -.-> fields["Redaction<br/>log field types"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is a valid trace active?"} -->|Yes| yesPath["Add trace and span identifiers"]
  decision -->|No| noPath["Log without trace identifiers"]
```

- Work started inside an operation sees the same request details, and the caller's own
  context returns when the operation ends.
- Two overlapping requests can share one logger because the details are read afresh for
  every entry.
- Trace and span identifiers are added only when they are valid, and an active trace exists
  only when the host enables tracing.
- The context is diagnostic information held in memory, so it grants no permissions and
  stays within its own process.

## What it is responsible for

- Give an operation and the work it starts access to the same request details.
- Restore the caller’s context when control returns to it.
- Prepare fields for each log entry, including valid trace and span identifiers.

The context holds diagnostic details in memory. It grants no permissions
and does not travel to another process.

## Processes it handles

Two requests use one logger. The first handler waits. The second handler
starts and finishes, then the first writes another line. The logger reads
the context for the active operation each time. It leaves the two requests’
details separate without a second logger.

## How to run or test it

This example reads `request-a` during the operation.

```ts
import { getContext, runWithContext } from '@opencrane/observability-context';

function readRequest()
{
  return getContext()?.requestId;
}

const current = runWithContext({ requestId: 'request-a' }, readRequest);
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/observability-context
nice -n 10 npx vitest run --maxWorkers=1 libs/observability/context/test
```

## Where to read more

- [Request details and output fields](README.robot.md)
- [Implementation](src/README.md) and [examples](test/README.md)
- [Concurrent requests through the logger](../handlers/test/README.md)

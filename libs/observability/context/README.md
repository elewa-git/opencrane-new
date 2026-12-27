# Request context for service logs

## What this is

Keep request and trace details with the right work as a service handles concurrent requests.
A worker can pause while waiting for a database. When it resumes, its log
entries must still identify the original request even if another job has run
in the meantime.

## Where it fits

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

# Event handler logs and traces

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Observability](../README.md) › Event handler logs and traces

**Processing a saved event**

Pick up a saved event → **Record the handling attempt** → Let the caller decide on a retry

## What this is

A worker may need several tries to handle a saved event, such as when a table update fails.
This library records when each try started, how long it took and how it ended. An operator
can then see how far the work got and whether a retry succeeded.

## Where it fits

The job queue and the projection runner wrap their work in this recorder, then use the
returned result or original failure to choose what happens next.

The [job queue](../../handlers/queue/src/queue.ts) and the
[projection runner](../../projections/main/src/runner.ts) use this
[Observability](../README.md) library inside their own process.
It adds the event and attempt to the [shared log context](../context/src/context.ts).
When the host enables OpenTelemetry, a span records the timing of the operation.
Without a trace collector, the service still writes its logs.
[Redaction](../redaction/README.md) supplies the marker used for a failure
that cannot be safely converted to text.

```mermaid
flowchart LR
  jobs["Handlers<br/>Job queue"] -.-> attempts["Observability<br/>Handler attempts"]
  tables["Projections<br/>Table updates"] -.-> attempts
  attempts -.-> rules["Redaction marker"]
  attempts -.-> context["Observability<br/>Request context"]
  attempts -->|records outcome| logs["Service logger"]
  logs -.-> context
  attempts -->|when enabled| spans["OpenTelemetry<br/>Trace timing"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the attempt succeed?"} -->|Yes| yesPath["Record success and return the result"]
  decision -->|No| noPath["Record failure and pass it back"]
```

- Each completed attempt has one start and one outcome, so a retry appears as a separate
  record.
- Work inside the handler shares the same event and attempt details in its logs.
- A failure goes back to the caller unchanged, and the caller decides whether to retry.
- Recording leaves the saved event and the worker's position as they were.
- Logs are still written when there is no trace collector.

## What it is responsible for

- Record one start and one outcome for an attempt.
- Give work done inside the handler the same event and attempt details.
- Return the result or pass the original failure back to the caller.
  The caller decides whether to retry.

## Processes it handles

The queue starts work on a saved change. The first attempt fails while
updating a table. The log shows the event, job name, duration and failure.
If the queue retries, a second attempt records its own result. Neither
entry changes the saved event or moves a worker’s position.

## How to run or test it

Run the tests from the repository root. They use a local trace recorder
and also check the behaviour when tracing is off.

```sh
nice -n 10 npm run typecheck -w @opencrane/observability-handlers
nice -n 10 npx vitest run --maxWorkers=1 libs/observability/handlers/test
```

Use the logger supplied by the host. Pass only identifiers safe to record.

```ts
import type { Logger } from '@opencrane/observability/service-logger.types';
import { runHandler } from '@opencrane/observability-handlers';
import type { HandlerRun } from '@opencrane/observability-handlers/types';

function recordUpdate(logger: Logger, attempt: HandlerRun, update: () => Promise<void>)
{
  return runHandler(logger, attempt, update);
}
```

## Where to read more

- [Attempt fields and failure handling](README.robot.md)
- [Logging code](src/README.md) and [trace examples](test/README.md)
- [Service logging and private data](../main/README.robot.md)

# Observability

## What this is

Observability helps operators follow a request and find where it slowed down or failed.
A member might see a saved change before a background job finishes. An operator
can use the job's name, timing and outcome to investigate without asking for
the member's message.

## Where it fits

This shared library supports the [business and platform domains](../../docs/architecture/areas.md).
Its [main package](main/README.md) runs inside the services and workers that use it.
It writes structured logs to the process output. The hosting system collects them.
[Handler recording](handlers/README.md) uses that logger to follow one attempt
to handle a saved event. [Redaction rules](redaction/README.md) help Server
and the logger decide which details to hide.
[Log sanitisation](sanitisation/README.md) checks causes and applies
those rules to every finished log line.
[Request context](context/README.md) keeps concurrent requests separate
when handlers share a logger.

[Server](../../apps/server/src/main.ts) can also send traces to a configured
OpenTelemetry collector. A trace shows the timing of related steps.
[Ops](../../apps/ops/src/worker.ts) uses the same logging tools.
[Event Store](../event-store/README.md) holds the record of which changes took effect.

```mermaid
flowchart LR
  server["apps/server<br/>member requests"] -.-> obs["libs/observability<br/>logs and timing"]
  ops["apps/ops<br/>background workers"] -.-> obs
  attempts["Handlers and Projections<br/>Handler attempts"] -.-> context["Request context"]
  obs -.-> context
  attempts -->|report outcome| obs
  attempts -.-> rules["Log sanitisation<br/>and redaction rules"]
  server -.-> rules
  obs -.-> rules
  obs -->|writes structured logs| output["Process output<br/>service logs"]
  server -->|exports configured traces| collector["OpenTelemetry collector<br/>request timings"]
```

## What it is responsible for

- Carry a request ID through related work inside one process.
- Record how long a job took and whether it finished or failed.
- Hide sensitive fields and remove private details from selected addresses and errors.
- Check failures before Server logs a problem sending its final traces.

## Processes it handles

1. **A request crosses several functions.** The server supplies a request ID.
   Each log line in that work can carry the ID, so an operator can follow the
   request while other people are using the service.
2. **A background job fails.** Observability records the failure and returns
   the error to the caller. [Handlers](../handlers/README.md) manages retries.
3. **Tracing is off.** Services still write logs. An operator can investigate a
   failed job even when there is no collector.

## How to run or test it

Run from the repository root. The [logger tests](main/test/logger.test.ts)
inspect the actual output in memory, without a collector.

```sh
nice -n 10 npm run typecheck -w @opencrane/observability
nice -n 10 npx vitest run libs/observability/main/test/logger.test.ts
```

Attach a request ID to a log line without including the request body.

```ts
import { createLogger } from '@opencrane/observability';
import { runWithContext } from '@opencrane/observability-context';

const log = createLogger('server');
function recordStart() {
  log.info({ operation: 'chat.list' }, 'Loading conversations');
}
runWithContext({ requestId: 'example-1' }, recordStart);
```

## Where to read more

- [Logging and tracing settings](main/README.robot.md) explain filtering and shutdown.
- [Handler logging](handlers/src/handler-log.ts) records one attempt at a job.
- [Projections](../projections/README.md) explains how workers update read tables.

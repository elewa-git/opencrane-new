# Service logger

## What this is

Write service logs with request details and check each complete line before output.
If a background job fails, an operator can use the service name and
request identifier to find related messages. The logger keeps private
headers and database error text out of the final output.

## Where it fits

[Server](../../../apps/server/src/main.ts) and [Ops](../../../apps/ops/src/worker.ts)
each create a logger using this package. The host collects its output.
A worker passes its logger to [handler recording](../handlers/README.md)
when processing a saved event.

The [Observability domain](../README.md) shares one [request context](../context/README.md)
across those operations. [Log sanitisation](../sanitisation/README.md) checks
each finished line using the [redaction rules](../redaction/README.md)
for field names and addresses.

```mermaid
flowchart LR
  server["Server"] -.-> logger["Service logger"]
  ops["Ops workers"] -.-> logger
  workers["Handler recording"] -->|reports result| logger
  workers -.-> context["Request context"]
  logger -.-> context
  logger -.-> clean["Log sanitisation"]
  clean -.-> rules["Redaction rules"]
  logger -->|writes checked lines| output["Standard output<br/>or supplied destination"]
```

## What it is responsible for

- Use the service name and selected log level for every record.
- Include the active request identifier and any valid trace identifiers.
- Apply the final check even to fields added by a child logger or a custom serialiser.
- Write the checked line to standard output or the destination the caller supplied.

[Server tracing](../../../apps/server/src/telemetry/README.md) sends timing
details to a collector when configured. The service logger works with tracing
switched off.

## Processes it handles

When a worker reports a failure, the logger collects the active request
details and turns the error into structured data. It asks the sanitiser
to check the complete line before writing it. A test can supply an
[in-memory destination](../../../tests/fixtures/logging/README.md)
to inspect exactly what a service would write.

## How to run or test it

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/observability tests/fixtures/logging/test
nice -n 10 npm run typecheck -w libs/observability/main
```

This example writes a startup log line.

```ts
import { createLogger } from '@opencrane/observability';

const logger = createLogger('example');
const details = { operation: 'startup' };
logger.info(details, 'ready');
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [Logger details](README.robot.md) describe output checks, settings and tests.
- [The background workers](../../../apps/ops/README.md) and [event handlers](../../handlers/README.md) use these logs.
- [The glossary](../../../GLOSSARY.md) explains shared system terms.

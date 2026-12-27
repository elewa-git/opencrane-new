# Observability

## What this is

Shared logs and optional traces for OpenCrane services and background work.
It gives services the same log format and removes sensitive fields and private
ids from selected web addresses. It checks log fields with Zod as it reads
them, so a deeply nested record cannot make the logger follow it indefinitely.
It also hides private database error text.
Traces are timing records that help explain how long each step of a request took.

## Where it fits

The [Observability domain](../README.md) gives the
[server](../../../apps/server/src/main.ts) and [workers](../../../apps/ops/src/worker.ts)
a common way to report a failure. This package filters the log fields and writes
to the program's console. The hosting system collects that output. Server also
starts tracing and sends timings to a collector when one is configured.
[Handler recording](../handlers/README.md) uses the same logger and
[request context](../context/README.md) when a worker processes an event.
[Log sanitisation](../sanitisation/README.md) checks the finished line
using the [redaction rules](../redaction/README.md) for field names and addresses.

```mermaid
flowchart LR
  server["apps/server<br/>back end"] -.-> obs["libs/observability/main<br/>service logger"]
  ops["apps/ops<br/>background workers"] -.-> obs
  attempts["Handlers and Projections<br/>Handler attempts"] -.-> context["Request context"]
  obs -.-> context
  attempts -.-> obs
  obs -.-> clean["Log sanitisation"]
  clean -.-> rules["Redaction rules"]
  attempts -.-> clean
  server -.-> clean
  server -.-> rules
  attempts -.-> rules
  obs -->|writes logs| output["Console output<br/>collected by hosting"]
```

## What it is responsible for

- Write consistent, safe logs, using a [test destination](../../../tests/fixtures/logging/README.md)
  when checking the output.
- Keep error details available to the logger while it removes private fields.
- Hide member and conversation ids in selected web addresses, such as a
  conversation's history page.
- Carry safe request ids into later work so related log lines can be found together.
- Carry the event details supplied by [handler recording](../handlers/README.md)
  while a [handler](../../../GLOSSARY.md#reaction-handler) runs after a saved change.
- Check failures from the [Server tracing adapter](../../../apps/server/src/telemetry/README.md)
  before Server records them in its log.

## Processes it handles

1. **A service starts.** It creates a logger. The server also starts tracing when
   a collector address is configured.
2. **A request or job runs.** Log lines carry safe identifiers for the work. The
   [handler recorder](../handlers/src/handler-log.ts) records the duration
   and result, then passes failures back to the caller.
3. **The server shuts down.** It sends any waiting timing records. If sending
   fails, it gives the service the checked cause. The service decides whether
   to log it and continue or signal that shutdown failed.

## How to run or test it

```sh
nice -n 10 npm test -- libs/observability
nice -n 10 npm run typecheck -w libs/observability/main
```

A small example writes a startup log line:

```ts
import { createLogger } from '@opencrane/observability';

const logger = createLogger('example');
logger.info({ operation: 'startup' }, 'ready');
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [Logger details](README.robot.md) describe output checks, settings and tests.
- [The background workers](../../../apps/ops/README.md) and [event handlers](../../handlers/README.md) use these logs.
- [The glossary](../../../GLOSSARY.md) explains shared system terms.

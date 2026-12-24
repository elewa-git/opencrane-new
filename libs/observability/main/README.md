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

```mermaid
flowchart LR
  parent["libs/<br/>shared libraries"] --> obs["libs/observability<br/>safe logs and traces"]
  server["apps/server<br/>back end"] -.-> obs
  ops["apps/ops<br/>background workers"] -.-> obs
  handlers["libs/handlers<br/>background jobs"] -.-> obs
  projections["libs/projections<br/>read tables"] -.-> obs
  obs -->|writes logs| output["Console output<br/>collected by hosting"]
  obs -->|sends timing records| collector["Trace collector<br/>optional service"]
```

## What it is responsible for

- Write consistent, safe logs, with a shared test helper for inspecting the output.
- Keep error details available to the logger while it removes private fields.
- Hide member and conversation ids in selected web addresses, such as a
  conversation's history page.
- Carry safe request ids into later work so related log lines can be found together.
- Record when an event handler starts, finishes or fails, and how long it takes.
  A [handler](../../../GLOSSARY.md#reaction-handler) runs work after a saved change.
- Start optional timing records using OpenTelemetry, a standard tracing toolkit.
- Send any waiting timing records before shutting down, and say if that fails.

## Processes it handles

1. **A service starts.** It creates a logger. The server also starts tracing when
   a collector address is configured; the background workers do not start it yet.
2. **A request or job runs.** Log lines carry safe identifiers for the work. The
   handler helper records its duration and result, then passes failures back to the
   caller to decide what happens next.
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
import { createLogger } from '@opencrane/observability/logger';

const logger = createLogger('example');
logger.info({ operation: 'startup' }, 'ready');
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): redaction rules, settings, shutdown behaviour and tests.
- [The background workers](../../../apps/ops/README.md) and [event handlers](../../handlers/README.md) use these logs.
- [The glossary](../../../GLOSSARY.md) explains shared system terms.

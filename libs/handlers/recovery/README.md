# Interrupted event reads

## What this is

Keep a worker running when its connection to the event log briefly fails.
Stop after four retries so an operator can investigate a lasting outage.

## Where it fits

The [Handlers domain](../README.md) delivers saved work. Its
[dispatcher](../main/src/dispatcher.ts) uses this package to retry a request
for work or an acknowledgement. The [Computer watcher](../../computers/lifecycle/README.md)
and [Ops projector](../../../apps/ops/src/projector/README.md) use it when
reading the next events. Each caller supplies its own operation and
shutdown signal. The package starts no service and stores no events.

```mermaid
flowchart LR
  worker["Ops worker"] -->|supplies the operation| retry["Read recovery"]
  retry -->|recognises an outage| store["Event Store"]
  retry -->|recognises a read timeout| tables["Projections"]
```

## What it is responsible for

Identify temporary failures while reading from NATS JetStream, the event
log. Wait before retrying, report the attempt and honour shutdown requests.
Propagate a gap in the event stream or a failed table update to the caller.

## Processes it handles

A projector waits for the next event. If the request times out, the worker
tries the same read again. A successful read lets the projector apply the
event once. If retries run out, the last failure remains available as the
cause of the error.

## How to run or test it

Run from the repository root. The tests control the clock and need no server.

```sh
nice -n 10 npm run typecheck -w @opencrane/handlers-recovery
nice -n 10 npx vitest run --maxWorkers=1 libs/handlers/recovery/test
```

Use the read check only for a failure while acquiring an event.

```ts
import { isEventInputUnavailable } from '@opencrane/handlers-recovery/event-input';

const failure = new Error('Missing event');
const retry = isEventInputUnavailable(failure);
```

## Where to read more

- [Implementation](src/README.md) describes how a retry starts and stops.
- [Tests](test/README.md) cover cancellation and the delay between attempts.
- [Recovery contract](README.robot.md) gives the exact delays and error handling.

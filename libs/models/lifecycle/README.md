# Private service shutdown

## What this is

Finish each private service's shutdown before releasing a silo lease.
When the gateway stops, its installation agent may still be saving a result.
Keep the event store available until every service that needs it has finished.

## Where it fits

Within [Models](../README.md), the [private launcher](../../../apps/server/src/models-main.ts) owns the order
in which services release a silo's resources. [Agent Gateway](../../../apps/agent-gateway/README.md)
also has to stop its tool listener and drain the installation agent. Both use
the same shutdown rule in their own process.

```mermaid
flowchart LR
  launcher["Private launcher"] -.-> stop["Shutdown steps"]
  gateway["Agent Gateway"] -.-> stop
  stop -->|Begin| first["Close a resource"]
  first -->|Even after a failure| last["Finish remaining steps"]
  last -->|After the final step| report["Return or report failures"]
```

## What it is responsible for

Wait for each step in order. If a step fails, finish the rest before reporting
the error. The caller supplies every operation and owns all sockets and storage.

## Processes it handles

If closing the relay fails, the gateway and installer still stop.
A single failure reaches the caller unchanged. Several failures arrive
together in the same order as the steps.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/models-lifecycle
nice -n 10 npx vitest run libs/models/lifecycle/test
```

Pass functions that close their own resources. Each must finish before the next begins.

```ts
import { closeServices } from '@opencrane/models-lifecycle/shutdown';

await closeServices([stopReceiver, stopInstaller]);
```

## Where to read more

See the [shutdown contract](README.robot.md), [source guide](src/README.md)
and [failure cases](test/README.md).

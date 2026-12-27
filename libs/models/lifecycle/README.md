# Private service shutdown

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Private service shutdown

**Stopping a silo's private services**

Ask services to stop → **Finish each shutdown step** → Release the silo lease

## What this is

When the gateway stops, its installation agent may still be saving a result. Closing the
event store too early could leave that work without a place to save. This library runs the
closing steps in the order supplied, so shared resources can be closed after the services
that need them.

## Where it fits

The private launcher and Agent Gateway each supply their own closing steps and receive any
failures once all the steps have run.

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

### Business logic

```mermaid
flowchart TD
  decision{"Did any step fail?"} -->|Yes| yesPath["Finish the rest, then report failures"]
  decision -->|No| noPath["Finish normally"]
```

- Each step must finish or fail before the next one begins.
- A failed step does not stop the rest, so the gateway and installer are still asked to stop
  if closing the relay fails.
- A single failure reaches the caller unchanged, while several failures are reported
  together in step order.
- The caller remains responsible for its own sockets and storage and supplies the operation
  that closes each one.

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

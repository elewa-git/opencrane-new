# Worker selection

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Handlers](../README.md) › Worker selection

**Starting background workers**

Read installation settings → **Choose the enabled jobs** → Pass the list to the caller

## What this is

Installations do not all need the same background work. One may settle spending without
preparing Memory overnight, for example. This package works out which jobs an installation
should run, using the settings and service addresses it has.

## Where it fits

[Handlers](../README.md) separates job selection from the work of running a job.
[Ops](../../../apps/ops/src/worker.ts) uses the same list to start workers, size
the database pool and plan subscription upgrades. The development launcher
checks the list before starting services. Selection runs in each caller and
opens no database or network connection.

```mermaid
flowchart LR
  ops["Ops worker"] -->|Settings and store availability| selection["Worker selection"]
  upgrade["Subscription upgrade"] -->|Installation settings| selection
  dev["Development launcher"] -->|Installation settings| selection
  selection -.-> events["Events<br/>registered queue names"]
  selection -->|Ordered names| callers["Worker startup and upgrade checks"]
```

### Business logic

- Jobs needed by every installation are always included, in their established order.
- Choosing a job does not start it or contact the service it needs.

## What it is responsible for

- Return the jobs every installation runs in their established order.
- Add optional jobs only when their settings are available.
- Respect the worker’s actual check of the connection store.

## Processes it handles

**A worker starts.** Ops counts the selected jobs before opening the worker
pool. If the connection store cannot open, Ops leaves out connection cleanup
even when a path is configured.

**An installation is upgraded.** The upgrade command uses the same selection
as startup. The [dispatcher](../main/README.md) checks saved subscriptions
and queues any work needed for the change.

## How to run or test it

Run from the repository root. These checks need no external services.

```sh
nice -n 10 npm run typecheck -w @opencrane/handlers-selection
nice -n 10 npx vitest run libs/handlers/selection/test/dispatcher-handlers.test.ts
```

Read the default list without starting a worker.

```ts
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';

const names = dispatcherHandlerNames({});
```

## Where to read more

The [source guide](src/README.md) identifies the callers.
The [settings table](README.robot.md) lists the optional jobs in dispatch order.

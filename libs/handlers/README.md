# Handlers

## What this is

Handlers delivers the work that follows a saved change.
For example, when a person joins OpenCrane, a worker needs to apply their
permissions. If they requested a personal assistant, another job can set it
up. The person can close the page while those jobs run.

## Where it fits

Handlers belongs to the [Record domain](../../docs/architecture/areas.md#record).
[Ops](../../apps/ops/src/worker.ts) starts the dispatcher, which reads events
from NATS JetStream. [Worker selection](selection/README.md) gives Ops the list
of enabled jobs. The [main package](main/README.md) stores them in PostgreSQL
and runs them in the worker process. [Subscription checks](subscriptions/README.md)
check live jobs against the event catalogue and identify which jobs need to start
or stop receiving an event.

[Events](../events/README.md) names the jobs that follow each kind of change.
The library that owns a job decides what to do. For instance,
[Authz](../authz/README.md) applies permissions and
[Computers](../computers/README.md) claims a computer for an assistant.

```mermaid
flowchart LR
  ops["apps/ops<br/>worker process"] -.-> jobs["libs/handlers<br/>dispatch and retries"]
  ops -.->|chooses enabled jobs| selection["Worker selection"]
  jobs -.->|compare saved subscriptions| changes["Subscription checks"]
  selection -.-> events
  jobs -.-> events["libs/events<br/>job subscriptions"]
  nats["NATS JetStream<br/>event log"] -->|delivers saved changes| jobs
  jobs -->|stores jobs and results| pg["PostgreSQL<br/>job queue"]
  jobs -->|runs permission updates| authz["libs/authz<br/>permission changes"]
  jobs -->|runs computer claims| computers["libs/computers<br/>assistant computers"]
```

## What it is responsible for

The [jobs package](jobs/README.md) lets operators inspect or cancel a failed original.
[Read recovery](recovery/README.md) retries an interrupted event read or acknowledgement.

- Choose the jobs enabled for this installation and queue work for matching events.
- Keep related changes in order while unrelated jobs continue.
- Save completion with the job's database changes so retries can find the result.
- Retain failed jobs for investigation when automatic retries run out.

## Processes it handles

1. **A member joins.** The dispatcher queues the jobs for `member.joined`.
   The assistant creation job checks the member's choice. If an assistant is
   created, the new event triggers a separate job to claim its computer.
2. **A worker restarts.** The saved queue tells it what still needs attention.
   When an event arrives again, a recorded completion can prevent duplicate work.
3. **A job repeatedly fails.** Later work for the same item waits. An operator
   can inspect the failure and retry the original job once the cause is fixed.

## How to run or test it

Run from the repository root. The [dispatcher tests](selection/test/dispatcher-handlers.test.ts)
check job selection in memory without starting workers.

```sh
nice -n 10 npm run typecheck -w @opencrane/handlers-selection
nice -n 10 npx vitest run libs/handlers/selection/test/dispatcher-handlers.test.ts
```

Find out whether the default worker configuration includes computer claims.

```ts
import { HandlerQueue } from '@opencrane/events/handlers';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';

const enabled = dispatcherHandlerNames({});
const claimsComputers = enabled.includes(HandlerQueue.ClaimComputer);
```

## Where to read more

- [Why jobs use a queue](../../docs/adr/0004-handler-runtime.md) explains delivery and retries.
- [Event catalogue](../../docs/architecture/events.md) shows which jobs follow each change.
- [Worker contracts](main/README.robot.md) describe recovery, upgrades and database settings.

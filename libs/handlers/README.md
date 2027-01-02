# Handlers

[OpenCrane](../../README.md) › [Libraries](../README.md) › Handlers

**Finishing work in the background**

A change is saved → **Queue the enabled follow-up jobs** → Worker tries each job

## What this is

Some work continues after a person has closed the page. When someone joins OpenCrane, their
permissions must be applied and they may have asked for a personal assistant. This step
queues and runs those jobs, and keeps any that still fail after automatic retries so an
operator can review them.

## Where it fits

Ops runs the queue, while the library that owns each job decides what the work involves.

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

### Business logic

```mermaid
flowchart TD
  decision{"Did the job succeed?"} -->|Yes| yesPath["Record its completion"]
  decision -->|No| noPath["Retry or keep for review"]
```

- Only jobs enabled for the installation are queued, and one job's result can trigger
  another, such as claiming a computer for a new assistant.
- Completion is saved with the job's database changes, so a repeated event can find the
  result and avoid duplicate work.
- When automatic retries run out, the failed job is kept and later work for the same item
  waits.
- An operator can inspect or cancel the failed job, or retry it once the cause is fixed.

<details>
<summary>Technical details</summary>

Handlers belongs to the [Record domain](../../docs/architecture/areas.md#record).
[Ops](../../apps/ops/src/worker.ts) starts the [dispatcher](dispatcher/README.md), which reads events
from NATS JetStream. [Worker selection](selection/README.md) gives Ops the list
of enabled jobs. The [queue package](queue/README.md) stores them in PostgreSQL
and runs them in the worker process. The [main package](main/README.md) supplies the
registration function and shared job contracts. [Subscription checks](subscriptions/README.md)
check live jobs against the event catalogue and identify which jobs need to start
or stop receiving an event.

[Events](../events/README.md) names the jobs that follow each kind of change.
The library that owns a job decides what to do. For instance,
[Authz](../authz/README.md) applies permissions and
[Computers](../computers/README.md) claims a computer for an assistant.

</details>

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

Unit tests stay with their library. The [handler integration tests](../../tests/integration/handlers/README.md)
check the [queue](../../tests/integration/handlers/queue/README.md) and
[dispatcher](../../tests/integration/handlers/dispatch/README.md) with real services.
The whole-domain run needs the tools that `npm test` fetches. Its PostgreSQL tests also need
`PG_TEST_URL`, a PostgreSQL admin connection whose role can create databases.

```sh
nice -n 10 npx vitest run libs/handlers tests/integration/handlers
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

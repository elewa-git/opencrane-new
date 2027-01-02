# Handlers

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Handlers](../README.md) › Main

**Registering work for a saved event**

Ops supplies a job's code → **Register it for its reaction** → The queue runs it when an event needs it

## What this is

When a member joins, they may need permissions, an assistant and access to the default AI
models. This package lets Ops register the code for each job and defines the settings and
attempt details that jobs share. The [dispatcher](../dispatcher/README.md) saves the jobs
needed for each event, and the [queue](../queue/README.md) runs them. Because the jobs are
saved, the workers can carry on after a restart.

## Where it fits

```mermaid
flowchart LR
  ops["apps/ops<br/>worker selection"] -.->|registers enabled jobs| handlers["libs/handlers/main<br/>registration and job contracts"]
  dispatcher["libs/handlers/dispatcher<br/>event dispatch"] -.->|uses contracts| handlers
  queue["libs/handlers/queue<br/>job runtime"] -.->|uses contracts| handlers
  nats["NATS JetStream<br/>saved event log"] -->|delivers events| dispatcher
  dispatcher -->|confirms queued work| nats
  dispatcher -.-> events["Events and Event Store<br/>subscriptions and decoding"]
  dispatcher -.->|compare saved jobs| subscriptions["Subscription checks"]
  dispatcher -->|queues jobs| queue
  dispatcher -->|saves position| pg["PostgreSQL<br/>job storage"]
  queue -->|saves jobs and results| pg
  queue -->|runs registered permission job| authz["libs/authz/main<br/>permission updates"]
  queue -->|runs registered Memory job| memory["libs/memory/preparation<br/>request to Agent Gateway"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Subscriptions unchanged?"} -->|Yes| yesPath["Resume queued jobs"]
  decision -->|No| noPath["Wait for upgrade"]
```

- Related jobs, such as changes for one member, run in order while unrelated jobs can run
  alongside them.
- Failed work is retried within the limits set for that job, and a job that runs out of
  retries stays on the list for an operator to review.
- Completion is saved together with a job's table changes, so a repeat does not apply those
  changes twice.
- That protection covers the table changes only and does not promise that a call to another
  service happens just once.

<details>
<summary>Technical details</summary>

A background response to an event is called a
[reaction](../../../GLOSSARY.md#reaction-handler), such as
creating an assistant after a member joins. A saved job list lets the workers
continue after a restart and retry work that fails.

[Handlers](../README.md) belongs to the [Record domain](../../../docs/architecture/areas.md#record).
Ops runs the registered code inside its worker process.
[Setup](../../../apps/ops/src/provisioning/provision.ts) creates the NATS
consumer that tracks event deliveries. [Ops](../../../apps/ops/src/worker.ts)
uses [worker selection](../selection/README.md) to decide which jobs to run,
then starts the [dispatcher](../dispatcher/src/dispatcher.ts).
[Subscription checks](../subscriptions/README.md) check live triggers against the event catalogue
and compare the proposed jobs with the saved ones.
Setup and Ops both import
`@opencrane/handlers-dispatcher` directly.

When a member joins, [Events](../../events/main/src/handlers.ts) lists the jobs
that follow. The dispatcher saves the jobs and its place in the log together
in PostgreSQL, then confirms delivery to NATS. If the confirmation is lost,
the saved position tells the dispatcher which events it has already queued.

Ops supplies the code for each job. For example, the
[permission job](../../authz/main/src/members.ts) updates OpenFGA.
The [nightly Memory job](../../memory/preparation/src/handler.ts) sends the scope and night
identifiers to [Agent Gateway](../../../apps/agent-gateway/README.md).
Its [private route](../../memory/preparation/src/receiver.ts)
checks the request before allowing preparation.
The queue uses [handler recording](../../observability/handlers/README.md)
to log attempts when it can share the event details safely.

</details>

## What it is responsible for

This package owns registration and the shared job contracts. The
[dispatcher](../dispatcher/README.md) and [queue](../queue/README.md) use them to
carry out the event and job handling below.

- Check the registered jobs against the subscriptions saved for this installation.
- Read new events and queue the reactions that subscribe to them.
- Help table workers and the computer watcher recognise interrupted event reads.
- Run related jobs in order, such as changes for one member. Let unrelated jobs
  run alongside them in other queues, with one worker per queue by default.
- Keep queued jobs safe across restarts, so none are lost.
- Load settings for new queues before their pollers start. Stop startup if that read fails.
- Keep dispatch working when reactions use the other database connections.
- Keep a welcome completion's member identifier out of worker attempt logs.
- Define the inputs and result that the [image worker](../../../infra/clamav/README.md)
  and background job share. Give the job time to scan files and run its separate tools.
- Retry failed work. Keep a job that exhausts its retries on the list and put a
  copy on a separate failure list for operators.
- Save completion in the same database step as a reaction's table changes,
  so a repeated job does not apply those changes twice.
- Let operators retry a failed job after checking its cause.
  The [jobs package](../jobs/README.md) handles an operator's request to cancel it.
- Add jobs for older events when a release introduces a new subscription.
- Let workers restart with queued jobs when their subscriptions have not changed.
- Resume pulling from the same event consumer after brief interruptions. Report
  lasting dispatch failures before releasing the database lock so the local stack
  stops saying the worker is ready.
- Send a saved nightly scope and date to Agent Gateway for checked preparation.

## Processes it handles

1. **A member joins.** The dispatcher reads the saved event and queues work to
   update permissions, create an assistant when requested and allow the default
   AI models. Each reaction checks the current saved state before acting.
2. **A reaction fails.** Later jobs for the same item wait while unrelated jobs
   continue. The failed job remains available for an operator to repair and retry.
   Memory cleanup also records when cleanup is unavailable after retries run out.
   On restart, the dispatcher retries those original cleanup jobs in order with the
   normal retry allowance. A saved completion prevents the work from happening twice.
3. **A release changes subscriptions.** Startup can check subscriptions before admitting members. The dispatcher reports a
   change and waits for shutdown. The upgrade adds jobs for relevant older events only once
   every other program using the database has stopped. Its preview also counts old events
   for removed subscriptions, so the local stack can ask for manual maintenance when needed.
   Completed work stays completed.

## How to run or test it

The setup command waits up to five seconds for each NATS stream lookup or creation
request. This gives a busy server time to create the event log before workers start.

The [worker selection tests](../selection/test/README.md) check which jobs Ops enables.
This package has no local tests. The [queue suite](../../../tests/integration/handlers/queue/README.md)
and [dispatch suite](../../../tests/integration/handlers/dispatch/README.md) check registered
jobs with real services, while unit tests stay with their library.

Run these commands from the repository root. The test command covers the whole handlers
domain and needs the tools that `npm test` fetches. PostgreSQL tests also need `PG_TEST_URL`,
a PostgreSQL admin connection whose role can create databases.

```sh
nice -n 10 npm run typecheck -w libs/handlers/main
nice -n 10 npx vitest run libs/handlers tests/integration/handlers
```

Each reaction receives the saved event, a database transaction and the attempt’s
cancellation signal and deadline. Gateway preparation uses these limits to stop work
and release its database lock when the attempt expires. This example
registers a reaction that only runs a harmless query. A real reaction changes
its own tables through the same transaction. The name must come from the reaction
list in `libs/events`.

```ts
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';
import type { Query } from '@opencrane/projections/db';

async function checkEvent(event: EventEnvelope, transaction: Query): Promise<void> {
  await transaction.query('SELECT $1::text', [event.id]);
}

const handler = registerHandler('claim-computer', checkEvent);
```

Tests that need a real queue can import `fixture` from `@opencrane/handlers-fixture`.
Use `clockDatabase` from the same module to apply the test clock to jobs
without opening a second connection pool. The [fixture guide](../../../tests/fixtures/handlers/README.md)
explains the shared test services. Its `/sessions` subpath supplies session diagnostics,
and `/upgrade` supplies handlers for upgrade tests.
The [nightly memory tests](../../../apps/ops/test/memory/maintenance/nightly-memory.test.ts) import
`scheduleNightly` from [the queue module](../queue/src/queue.ts) through
`@opencrane/handlers-queue`. This lets them check how Ops retries a missed
scan using the same schedule as the worker.

## Where to read more

- [Implementation](src/README.md), [tests](../../../tests/integration/handlers/README.md) and [other libraries](../../README.md).
- [Event recovery checks](../../../infra/package/README.md): restores an earlier event copy
  after an interrupted subscription change, with reactions stopped.
- [README.robot.md](README.robot.md): queue rules, settings, recovery and tests.
- [Events](../../events/README.md): the list of reaction names and event types.
- [Projections](../../projections/README.md): database helpers used by reactions.
- [Why handlers run as queued jobs](../../../docs/adr/0004-handler-runtime.md).
- [Glossary](../../../GLOSSARY.md): plain meanings of shared terms.

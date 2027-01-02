# Failed jobs

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Handlers](../README.md) › Failed jobs

**Handling a failed background job**

Retries run out → **Review the failed job** → Cancel or keep it

## What this is

Background work, such as setting up an assistant for a new member, sometimes keeps failing
until the worker stops retrying. An operator then needs to see what went wrong before
deciding what to do. This package lists those failed jobs and can cancel one at the
operator's request.

## Where it fits

The [Handlers domain](../README.md) runs background jobs for saved events.
The [Ops command](../../../apps/ops/src/dispatcher/jobs.ts) sends an operator's
request here. The [subscription upgrade](../dispatcher/src/upgrade.ts) asks for a shorter
report that excludes retry counts and saved output. The command owns its database connection. This package uses
the [Projections database interface](../../projections/main/src/db.ts) to
access the pg-boss queue in PostgreSQL.

```mermaid
flowchart LR
  ops["Ops command"] -->|requests a report or cancellation| jobs["Failed jobs"]
  upgrade["Subscription upgrade"] -->|requests the short report| jobs
  jobs -->|lists originals or cancels one| postgres["PostgreSQL queue"]
```

### Business logic

- Looking at the report changes nothing in the queue.
- The copy of a failed job kept for diagnosis is left out of the list and cannot be
  cancelled.
- Cancelling a job leaves the saved records of completed work in place.

## What it is responsible for

List failed originals by queue and creation time. A failed job can also have
a copy for diagnosis. Leave these copies out of the list and refuse to
cancel them. Keep saved completion receipts intact.

## Processes it handles

An operator inspects the report and decides whether to cancel one job.
The queue checks that the original is still failed when it records the
cancellation. If another worker has already changed the job, the command
reports that it could not find a failed job with that ID.

## How to run or test it

Use the [Handlers test setup](../main/README.md#how-to-run-or-test-it)
to provide a disposable PostgreSQL database and NATS. Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/handlers-jobs
nice -n 10 npx vitest run --maxWorkers=1 libs/handlers/jobs/test
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/handlers/dispatch/test/upgrade.test.ts -t 'failed jobs|failed original|malformed cancellation'
```

Run `npm run ops -- jobs` with the dispatcher's database settings to
inspect failures without changing the queue.

A service that already has a queue connection can count failed originals
without opening another connection.

```ts
import { listFailedJobs } from '@opencrane/handlers-jobs';
import type { Query } from '@opencrane/projections/db';

async function countFailedJobs(db: Query)
{
  const jobs = await listFailedJobs(db);
  return jobs.length;
}
```

## Where to read more

- [Queue tests](test/README.md) check report ordering and cancellation in PostgreSQL.
- [Queue operations](src/README.md) describe the queries and return types.
- [Operator contract](README.robot.md) gives the fields and cancellation rules.

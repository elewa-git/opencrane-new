# Background job implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Main](../README.md) › Background job implementation

**Registering work for a saved event**

Receive a job's code → **Bind it to its reaction** → Pass the registered job to the worker

A saved change, such as a new member joining, can lead to work that must survive a restart.
This code registers the jobs that respond to the change and defines the details that each
attempt receives.

## What it is responsible for

Register reactions and define the contracts shared by the dispatcher, queue and job owners.

## Main files

- [`registration.ts`](registration.ts) binds one reaction to its event handler.
- [`queue.types.ts`](queue.types.ts) describes each worker callback and attempt. It also
  defines worker limits and values sent to PostgreSQL.

The [dispatcher](../../dispatcher/README.md) routes incoming events to registered work.
The [queue](../../queue/README.md) runs the jobs through pg-boss and resumes processing after
interruptions. These related files and packages support that work.

- [Subscription checks](../../subscriptions/README.md) identify jobs affected by an upgrade.
- [Dispatcher records](../../dispatcher/src/dispatcher.types.ts) describe checkpoints, interrupted scans and reports.
- [Dispatcher settings](../../selection/README.md) select enabled reactions for startup and upgrades.
- The [jobs package](../../jobs/README.md) supplies the short report for subscription upgrades.
- [Read recovery](../../recovery/README.md) identifies interruptions that workers can retry.
- [Nightly Memory](../../../memory/preparation/src/handler.ts) sends the saved night to Agent Gateway.
- [Handler recording](../../../observability/handlers/README.md) measures individual attempts.
- [`job-key.ts`](../../queue/src/job-key.ts) identifies jobs so repeated deliveries can be recognised.

## How it connects

The [operations process](../../../../apps/ops/README.md) starts the workers. The [model
library](../../../models/README.md) owns the decisions its jobs make about AI access.

See the [handlers guide](../README.md) for the wider context.

### Business logic

- Repeated deliveries of an event are recognised by the job's identity.
- Temporary interruptions can be retried, and processing resumes from saved progress.

<details>
<summary>Technical details</summary>

A saved change can trigger work that must survive a process restart. The dispatcher turns events
into jobs, and the queue tracks the outcome of each attempt. Both use the contracts defined here.

</details>

## How to run or test it

This package has no local tests. The [handler integration tests](../../../../tests/integration/handlers/README.md)
check registered jobs through the queue and dispatcher. The
[main guide](../README.md#how-to-run-or-test-it) gives the test command and its requirements.

Run this type check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/handlers/main
```

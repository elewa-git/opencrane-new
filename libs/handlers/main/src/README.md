# Background job implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Main](../README.md) › Background job implementation

**Acting on a saved event**

Receive a saved event → **Queue and run jobs** → Record each outcome

A saved change, such as a new member joining, can lead to work that must survive a restart.
This code queues the enabled jobs that respond to the change, runs them and records how each
attempt went.

## What it is responsible for

Register reactions, enqueue work in PostgreSQL through pg-boss and resume processing after
interruptions.

## Main files

- [Subscription checks](../../subscriptions/README.md) identify jobs affected by an upgrade.
- [Dispatcher records](dispatcher.types.ts) describe checkpoints, interrupted scans and reports.
- [Queue settings](queue.types.ts) define worker limits and values sent to PostgreSQL.
- [Dispatcher settings](../../selection/README.md) select enabled reactions for startup and upgrades.
- The [jobs package](../../jobs/README.md) supplies the short report for subscription upgrades.
- [Read recovery](../../recovery/README.md) identifies interruptions that workers can retry.
- [Registration](registration.ts) binds one reaction to its event handler.
- [Nightly Memory](../../../memory/preparation/src/handler.ts) sends the saved night to Agent Gateway.
- [`dispatcher.ts`](dispatcher.ts) routes incoming events to registered work.
- [`queue.types.ts`](queue.types.ts) describes each worker callback, attempt and queue setting.
- [`queue.ts`](queue.ts) connects the workers to the job queue.
  [Handler recording](../../../observability/handlers/README.md) measures individual attempts.
- [`job-key.ts`](job-key.ts) identifies jobs so repeated deliveries can be recognised.

## How it connects

The [operations process](../../../../apps/ops/README.md) starts the workers. The [model
library](../../../models/README.md) owns the decisions its jobs make about AI access.

See the [handlers guide](../README.md) for the wider context.

### Business logic

- Repeated deliveries of an event are recognised by the job's identity.
- Temporary interruptions can be retried, and processing resumes from saved progress.

<details>
<summary>Technical details</summary>

A saved change can trigger work that must survive a process restart. These modules dispatch events
to jobs and track the outcome of each attempt.

</details>

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/handlers/main
```

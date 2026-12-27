# Background job tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Main](../README.md) › Background job tests

**Acting on a saved event**

Start or interrupt a worker → **Check when work resumes** → Check nightly work is queued once

Workers can restart, lose their event feed or fail to start while jobs are waiting. These
tests recreate those problems and check that dispatch recovers. A failure could mean that
work starts too early, stays stuck after an interruption or is scheduled twice for the same
night.

## What it is responsible for

Verify dispatch readiness and recovery separately from the business effect of each job.

## Main files

- [Queue fixtures](helpers.ts) start PostgreSQL and NATS, and apply the test clock.
- [Scheduling](nightly.test.ts) checks that two schedulers deliver a single job at 02:00 UTC.
- [Worker selection tests](../../selection/test/README.md) check the order of optional jobs.
- [Recovery tests](../../recovery/test/README.md) check the handling of interrupted reads.
- [`dispatcher-readiness.test.ts`](dispatcher-readiness.test.ts) checks when dispatch can start.
- [`queue-startup.test.ts`](queue-startup.test.ts) covers queue initialisation.
- [`crash-process.ts`](crash-process.ts) provides a process for interruption tests.

## How it connects

These checks exercise the [implementation](../src/README.md). Tests for the underlying log belong
in the [event store](../../../../tests/integration/event-store/README.md).

See the [handlers guide](../README.md) for the wider context.

## How to run or test it

Run the queue startup test from the repository root with a disposable database in `PG_TEST_URL`.

```sh
nice -n 10 npm test -- libs/handlers/main/test/queue-startup.test.ts
```

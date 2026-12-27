# Background job tests

These checks exercise what happens to queued work when a worker cannot start, loses its event feed
or restarts.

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
in the [event store](../../../event-store/main/test/README.md).

See the [handlers guide](../README.md) for the wider context.

## How to run or test it

Run the queue startup test from the repository root with a disposable database in `PG_TEST_URL`.

```sh
nice -n 10 npm test -- libs/handlers/main/test/queue-startup.test.ts
```

# Background job tests

These checks exercise what happens to queued work when a worker cannot start, loses its event feed
or restarts.

## What it is responsible for

Verify dispatch readiness and recovery separately from the business effect of each job.

## Main files

- [Queue fixtures](helpers.ts) start PostgreSQL and NATS, and apply the test clock.
- [Scheduling](nightly.test.ts) checks that two schedulers deliver a single job at 02:00 UTC.
- [dispatcher-handlers.test.ts](dispatcher-handlers.test.ts) checks the order of optional jobs.
- [event-input.test.ts](event-input.test.ts) distinguishes interrupted reads from other failures.
- [`dispatcher-readiness.test.ts`](dispatcher-readiness.test.ts) checks when dispatch can start.
- [`queue-startup.test.ts`](queue-startup.test.ts) covers queue initialisation.
- [`jetstream-recovery.test.ts`](jetstream-recovery.test.ts) checks recovery on the event feed.
- [`crash-process.ts`](crash-process.ts) provides a process for interruption tests.

## How it connects

These checks exercise the [implementation](../src/README.md). Tests for the underlying log belong
in the [event store](../../../event-store/main/test/README.md).

See the [handlers guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/handlers/main/test/jetstream-recovery.test.ts
```

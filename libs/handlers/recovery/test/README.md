# Event recovery tests

Check that temporary failures allow a retry and that other errors reach
the caller.

## What it is responsible for

Control the clock, count attempts and check what a worker sees when it stops.

## Main files

- [Read failures](event-input.test.ts) distinguishes an outage from a gap in the log.
- [Retry timing](jetstream-recovery.test.ts) checks delays, cancellation and lasting failures.

## How it connects

The tests use the [recovery policy](../src/README.md) with errors from
the event store and read tables. [Ops tests](../../../../apps/ops/test/replay/README.md)
also exercise a worker with real storage.

## How to run or test it

From the repository root run
`nice -n 10 npx vitest run --maxWorkers=1 libs/handlers/recovery/test`.

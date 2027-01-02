# Event recovery tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Interrupted event reads](../README.md) › Event recovery tests

**Acting on a saved event**

Simulate a failed read → **Count retries and delays** → Confirm the worker's response

A worker should wait out a short outage but report a real problem promptly. These tests
control the clock and count attempts to check both cases. A failure could mean that a worker
gives up too soon, ignores a shutdown request or hides a gap in the event log.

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

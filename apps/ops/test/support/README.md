# Routine test controls

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Routine test controls

**Checking scheduled routines**

A test sets the time → **One worker is paused** → The other worker is checked

Problems between two workers often depend on exact timing. These controls let a test set the
clock and hold one database operation open while it watches the other worker. If a replay
writes events or contacts a service, the test fails because old work could have been
repeated.

## What it is responsible for

Supply a clock and hold individual database operations open while the test
checks the other worker. The production worker still decides when to act.

## Main files

- [Clock](routine-clock.ts) controls the time seen by the routine.
- [Leadership](routine-leadership.ts) identifies the session holding the database lock.
- [Claims](routine-claim.ts) and [handovers](routine-handoff.ts) let a test coordinate workers.
- [Effects](routine-effects.ts) fail the test if replay writes events or contacts a service.

## How it connects

The routine tests choose where to pause and what to check, while the production worker still
makes its own decisions about when to act and how to recover.

The [worker tests](../README.md) choose a point to pause and check the outcome.
The [worker](../../src/worker.ts) owns the real recovery behaviour.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/routine-leadership.test.ts`.

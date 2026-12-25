# Routine test controls

Control when a routine becomes due and how two workers share responsibility
for it during a restart.

## What it is responsible for

Supply a clock and hold individual database operations open while the test
checks the other worker. The production worker still decides when to act.

## Main files

- [Clock](routine-clock.ts) controls the time seen by the routine.
- [Leadership](routine-leadership.ts) identifies the session holding the database lock.
- [Claims](routine-claim.ts) and [handovers](routine-handoff.ts) let a test coordinate workers.
- [Effects](routine-effects.ts) fail the test if replay writes events or contacts a service.

## How it connects

The [worker tests](../README.md) choose a point to pause and check the outcome.
The [worker](../../src/worker.ts) owns the real recovery behaviour.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/routines/dispatch/routine-leadership.test.ts`.

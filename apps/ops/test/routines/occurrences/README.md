# Scheduled times

Check what happens when a worker reaches a scheduled time late or another
worker has already claimed it.

## What it is responsible for

Protect the order of saved occurrences across restarts and local clock changes.

## Main files

- [Due times](../../routine-due.test.ts) check access before a claim.
- [Missed times](routine-missed.test.ts) check how far a worker can advance.
- [Weekly schedules](routine-missed-weekly.test.ts) cover changes to local time.
- [Skips](routine-skip.test.ts) check that the worker changes only the intended occurrence.

## How it connects

The [worker](../../../src/README.md) reads the saved schedule. The tests use
[controlled clocks](../../support/README.md) to repeat the same timing conditions.

## How to run or test it

Follow the [worker test setup](../README.md) and run
`nice -n 10 npx vitest run apps/ops/test/routines/occurrences --maxWorkers=1`.

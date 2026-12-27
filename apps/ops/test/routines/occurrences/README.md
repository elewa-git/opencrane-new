# Scheduled times

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Background worker tests](../../README.md) › [Routine worker checks](../README.md) › Scheduled times

**Checking scheduled routines**

A scheduled time passes → **Tests change clocks or claims** → Saved order is checked

A worker may arrive late, find a time already claimed or cross a change in local time. These
tests repeat those moments with controlled clocks. A failure could mean a weekly routine
lands at the wrong time, a skip changes the wrong occurrence or the saved order is broken.

## What it is responsible for

Protect the order of saved occurrences across restarts and local clock changes.

## Main files

- [Due times](../../routine-due.test.ts) check access before a claim.
- [Missed times](routine-missed.test.ts) check how far a worker can advance.
- [Weekly schedules](routine-missed-weekly.test.ts) cover changes to local time.
- [Skips](routine-skip.test.ts) check that the worker changes only the intended occurrence.

## How it connects

The worker reads the saved schedule, and the tests check that access is confirmed before a
claim. Controlled clocks let maintainers repeat the same timing problem reliably.

The [worker](../../../src/README.md) reads the saved schedule. The tests use
[controlled clocks](../../support/README.md) to repeat the same timing conditions.

## How to run or test it

Follow the [worker test setup](../README.md) and run
`nice -n 10 npx vitest run apps/ops/test/routines/occurrences --maxWorkers=1`.

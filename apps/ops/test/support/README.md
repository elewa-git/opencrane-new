# Worker test controls

These helpers let a test choose when a routine is due and interrupt a worker
at a known point in its work.

## What it is responsible for

Provide controlled clocks, database sessions and worker processes. Keeping
these controls in the test setup lets a scenario reproduce a lost connection
or handover without relying on a lucky delay.

## Main files

- [routine-clock.ts](routine-clock.ts) controls the time the routine sees.
- [routine-leadership.ts](routine-leadership.ts) captures the database session holding the lock.
- [reaction-worker.ts](reaction-worker.ts) prepares a worker for event tests.
- [worker-faults.ts](worker-faults.ts) introduces failures for recovery tests.

## How it connects

The [worker tests](../README.md) choose the fault and check the result.
The [worker](../../src/worker.ts) owns the real recovery behaviour.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/ops/test/routine-leadership.test.ts
```

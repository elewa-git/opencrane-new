# Finish or stop an existing routine run

Trace how the current budget leader applies a stop after a failure or restart.

## What it is responsible for

Recheck the run and its allowance before closing the budget. Keep the
occurrence occupied until its Computer turn has ended. Recovery can finish
existing work without admitting a new turn.

## Main files

- [Routine lifecycle](routine-lifecycle.ts) finds saved restrictions on active runs.
- [Budget stop](routine-stop-budget.ts) applies a restriction to its allocation.
- [Finish](routine-finish.ts) checks the recorded outcome before releasing the run.
- [Spending](routine-spending.ts) links a turn to its reservation and final charge.
- [Evidence](routine-success.ts) matches the approved account, saved response and
  settled charge for an existing run.

## How it connects

The [private launcher](../../models-main.ts) supplies the existing budget owner
and leadership checks. [Delivery](../delivery/README.md) handles interruption
on the Computer socket. A successful run also needs [evidence](routine-success.ts)
from the model call and its settlement.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/results/routine-finish.test.ts
```

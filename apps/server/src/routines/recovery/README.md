# Finish or stop an existing routine run

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Routines in Server](../README.md) › Finish or stop an existing routine run

**Running a scheduled routine**

Find an unfinished run → **Finish or stop it** → Release the run

A failure or restart can leave a routine run half finished with money still set aside. This
step rechecks the run and its allowance, then finishes or stops the existing work. It never
admits a new turn.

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

The service currently in charge of spending uses these checks. Delivery interrupts the
Computer when a stop is needed.

The [private launcher](../../models-main.ts) supplies the existing budget owner
and leadership checks. [Delivery](../delivery/README.md) handles interruption
on the Computer socket. A successful run also needs [evidence](routine-success.ts)
from the model call and its settlement.

### Business logic

```mermaid
flowchart TD
  decision{"Computer turn ended?"} -->|Yes| yesPath["Check outcome and close budget"]
  decision -->|No| noPath["Keep the run occupied"]
```

- A run stays occupied until its Computer turn has ended.
- The run and its allowance are checked again before the budget closes.
- A successful run needs matching evidence of the approved account, saved response and
  settled charge.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/results/routine-finish.test.ts
```

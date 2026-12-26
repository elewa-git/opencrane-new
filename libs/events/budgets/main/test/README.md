# Refused work and stopped allowances

Keep the saved forms of a refused turn and a stopped root readable on replay.

## What it is responsible for

Check which records must identify the original event and which can refer to
a stop already recorded for another turn.

## Main files

- [Budget refusals](budget-refusal.test.ts) require both the existing stop
  and the conversation and turn that could not proceed. The same examples
  check all five causes and which limits support daily stops.
- [Root stops](root-stop.test.ts) require a positive position, subject and
  event id for stops triggered by an earlier change.

## How it connects

These tests read [limits](../src/limits.ts) and [root allowances](../src/budget-root.ts)
directly. [Registry tests](../../../../../tests/events/budgets/test/budget-receipts.test.ts) check the
connection between event names and the validators used at replay.

## How to run or test it

Run from the repository root. No budget writer or database is required.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/events/budgets/main/test
```

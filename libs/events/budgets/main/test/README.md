# Refused work and stopped allowances

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Budget events](../../README.md) › [Main](../README.md) › Refused work and stopped allowances

**Testing budget refusal and stop replay**

Load refusal and stop examples → **Check causes and earlier events** → Report any wrong result

When an existing stop prevents a turn from proceeding, the saved refusal must identify that
stop, the conversation and the turn. These tests check those links, all five stop causes and
which limits support daily stops. They also check that a stop triggered by an earlier change
identifies the original event. A failure warns that replay could reject a valid record or
lose the reason why work stopped.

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

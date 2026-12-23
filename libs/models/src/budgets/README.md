# Spending limits

A call can reserve money before its final cost is known. Read the saved changes
to see what remains, including amounts held for unfinished work.

## What it is responsible for

Check limits in integer euro cents. Keep the same command ID when recovering a
saved change. Report a requested stop separately from a confirmed one.

## Main files

- [budget-writer.ts](budget-writer.ts) orders changes for the active writer.
- [ceiling-command.ts](ceiling-command.ts) checks for an earlier change and prepares its receipt.
- [root-budget.ts](root-budget.ts) checks the payer for a turn.
- [Settlement](settlement/README.md) handles final charges.

## How it connects

The [budget actor](../actor.ts) uses these operations. The
[event store](../../../event-store/README.md) keeps the saved changes for replay.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/test/budget-recovery.test.ts` from the repository root.

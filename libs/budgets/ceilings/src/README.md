# Changing a spending limit

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Spending limits and receipts](../README.md) › Changing a spending limit

**Managing spending limits**

Receive a limit change → **Look for a saved result** → Prepare change or receipt

A caller who loses a reply needs to know whether the limit was changed. This code looks for
the original command in the saved budget events, along with any later stop. A new command is
prepared for the writer.

## What it is responsible for

Use saved budget events to recognise the original command and any later stop.
Leave the access check for new changes and the order of writes to the caller.

## Main files

- [ceiling.types.ts](ceiling.types.ts) describes the writer, proposed limit and validated change.
- [ceiling-command.ts](ceiling-command.ts) checks for retries before and after queuing.
- [ceiling-receipt-recovery.ts](ceiling-receipt-recovery.ts) rebuilds the last limit receipt.
- [budget-change.ts](budget-change.ts) checks current membership and access to saved receipts.
- [budget-migration.ts](budget-migration.ts) restores a missing default payer on older silos.

## How it connects

[Spending limits](../README.md) uses [Event Store](../../../event-store/README.md)
for the saved changes and [Replay](../../replay/README.md) to rebuild the budget.
[People](../../../people/README.md) checks whether the caller is still a member.
The [receipt contract](../../../protocol/models/budgets/src/choices.ts) names
each stop status. A request to stop work does not prove the work has ended.

### Business logic

- Retries are checked both before and after a command joins the queue.
- Current membership and access are checked before a saved receipt is shown.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-ceilings` from the repository root.

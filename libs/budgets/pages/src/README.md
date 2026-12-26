# Reading a saved budget

Load the spending snapshot that belongs to one silo.

## What it is responsible for

Check the snapshot, keep the caller's database deadline and optionally
apply newer events. Filter personal charges by requester and UTC month.
Server checks membership and chooses the member and assistant.

## Main files

- [budget-read.ts](budget-read.ts) reads a saved snapshot and can bring it up to date.
- [member-budget.ts](member-budget.ts) groups one member's charges by model.
- [budget-page.types.ts](budget-page.types.ts) lists the inputs shared by budget pages.

## How it connects

[Budget pages](../README.md) uses [Projections](../../../projections/README.md)
for database access and [Replay](../../replay/README.md) to apply a saved change.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-pages` from the repository root.

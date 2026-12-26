# Reading a saved budget

Load the spending snapshot that belongs to one silo.

## What it is responsible for

Check the snapshot, keep the caller's database deadline and optionally
apply newer events. Leave report filters and membership checks to the caller.

## Main files

- [budget-read.ts](budget-read.ts) reads a saved snapshot and can bring it up to date.
- [budget-page.types.ts](budget-page.types.ts) lists the inputs shared by budget pages.

## How it connects

[Budget pages](../README.md) uses [Projections](../../../projections/README.md)
for database access and [Replay](../../replay/README.md) to apply a saved change.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-pages` from the repository root.

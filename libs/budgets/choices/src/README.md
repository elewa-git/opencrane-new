# Reading and checking a choice

Use the same saved facts when showing and saving a spending choice.

## What it is responsible for

Check the candidate, its owner and the recorded status of its computer.
Return the observed positions to the caller making a change.

## Main files

- [budget-choices.ts](budget-choices.ts) loads one page and looks up the saved limits.
- [budget-resource.ts](budget-resource.ts) checks groups, assistants and computers.
- [Resource types](budget-resource.types.ts) distinguish saved facts from fields shown to the caller.
- [budget-scope.ts](budget-scope.ts) checks the selected payer before a new limit is saved.
- [refusal.ts](refusal.ts) returns a safe reason on the existing private connection.

## How it connects

[Spending choices](../README.md) uses [Projections](../../../projections/README.md)
to find candidates and [Event Store](../../../event-store/README.md) to check
the saved facts. The caller verifies current access.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-choices` from the repository root.

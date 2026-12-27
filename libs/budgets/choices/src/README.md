# Reading and checking a choice

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Spending choices](../README.md) › Reading and checking a choice

**Managing spending limits**

List possible choices → **Check the saved facts** → Return the checked result

A group or assistant can change after an administrator opens the list. This code uses the
same saved facts to show a choice and to check it before saving. That includes its owner and
the recorded status of its computer.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the choice still valid?"} -->|Yes| yesPath["Return the checked records"]
  decision -->|No| noPath["Explain the refusal"]
```

- The result identifies the saved records that must stay current while the caller makes a
  change.
- A refused choice returns a safe reason over the existing private connection.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-choices` from the repository root.

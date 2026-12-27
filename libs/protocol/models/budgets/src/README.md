# Budget fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Budget requests and replies](../README.md) › Budget fields

**Controlling model spending**

Administrator edits a limit → **Budget fields are checked** → Spending page shows the reply

An administrator changing a limit needs a clear answer about what was saved. This folder
checks the details passed between the Spending page and Server, including limits, payer
choices and stopped work. It also checks a member's own spending by model.

## What it is responsible for

Limit the data in a reply. Server still checks access and the budget writer
decides whether a requested change may proceed.

## Main files

- [Limits and stops](budgets.ts) check commands, saved limits, choices and stopped work.
- [Choice replies](choices.ts) distinguish a saved limit from an unavailable one.
- [Private budget](member-budget.ts) checks a member's own spending by model.
- [Budget types](budgets.types.ts) describe the three checked replies.

## How it connects

Web displays the checked replies, while Server uses the same field rules for incoming
requests.

Use [payer names](../../../../events/fields/src/budget.types.ts) and
[stop causes](../../../../events/budgets/main/src/limits.ts) with the
[stop states](../../spending/src/spending.types.ts) that
[Web](../../../../../apps/web/state/models/spending/README.md) displays.

### Business logic

- A saved limit and an unavailable limit are reported as separate answers.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-models-budgets` at the root.

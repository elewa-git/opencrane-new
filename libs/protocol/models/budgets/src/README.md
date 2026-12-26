# Budget fields

Check what crosses the boundary between the Spending page and Server.

## What it is responsible for

Limit the data in a reply. Server still checks access and the budget writer
decides whether a requested change may proceed.

## Main files

- [Limits and stops](budgets.ts) check commands, saved limits, choices and stopped work.
- [Choice replies](choices.ts) distinguish a saved limit from an unavailable one.
- [Private budget](member-budget.ts) checks a member's own spending by model.
- [Budget types](budgets.types.ts) describe the three checked replies.

## How it connects

Use [payer names](../../../../events/fields/src/budget.types.ts) and
[stop causes](../../../../events/budgets/main/src/limits.ts) with the
[stop states](../../spending/src/spending.types.ts) that
[Web](../../../../../apps/web/state/models/spending/README.md) displays.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-models-budgets` at the root.

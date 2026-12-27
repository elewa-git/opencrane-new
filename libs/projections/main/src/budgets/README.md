# Spending tables

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Projections](../../README.md) › [Read table implementation](../README.md) › Spending tables

**Checking spending after an upgrade**

Replay saved charges → **Compare spending tables** → Review any differences

After an upgrade, an operator needs to know that every charge survived. This part compares
the current spending records with a fresh copy rebuilt from saved history. Spending can be
looked up by group, assistant and month.

## What it is responsible for

Create indexes for spending by group, assistant and month. Keep individual reports
separate from the latest outcome. Compare matching rows in a stable order so a
different database scan order cannot cause a false difference.

## Main files

- [tables.ts](tables.ts) creates the call, report and current outcome tables.
- [compare.ts](compare.ts) checks each balance and compares charges in batches.

## How it connects

Budget accounting calculates the costs, uses these definitions to prepare live and temporary
tables, and then checks that their rows agree.

[Budget accounting](../../../../budgets/accounting/README.md) calculates costs and
applies each saved event. It imports `@opencrane/projections/budgets/tables` to set up
the live and temporary PostgreSQL tables. It uses `@opencrane/projections/budgets/compare`
to check that both sets of rows agree. Column order can differ between tables.
A changed timestamp, an amount of zero in place of a missing charge or an array
in a different order still counts as a change.
Only the event log can restore the original data. Comparing the tables sends no calls.

### Business logic

```mermaid
flowchart TD
  decision{"Do both sets of rows agree?"} -->|Yes| yesPath["Confirm charges were preserved"]
  decision -->|No| noPath["Report a difference"]
```

- Individual reports are kept separate from the latest outcome of a call.
- A different column or row order is accepted, but a changed time or a reordered list inside
  a row counts as a difference.
- A zero amount and a missing charge are treated as different.
- Comparison sends no calls, and only the event log can restore the original data.

## How to run or test it

With the [test services](../../../../models/main/README.robot.md#run-and-test) running,
use `nice -n 10 npx vitest run libs/models/main/test/accounting.test.ts`.
Check that late charges and conflicting reports survive a replay.

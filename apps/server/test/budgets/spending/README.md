# Spending reports

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Budget checks](../README.md) › Spending reports

**Checking spending reports**

Make a paid model call → **Compare report and records** → Investigate any difference

Administrators need spending reports that agree with the recorded charges. These tests
follow a model call from its first reservation to its final cost, then compare the report
with the saved records. A failure could show the wrong amount or month, mix report pages or
reveal charges after permission ends.

## What it is responsible for

Check that a page belongs to the same caller, filters and generation as the previous
page. Recheck the reader’s membership after the database returns. Refuse the report
if permission has ended or the source cannot confirm a charge.

## Main files

- [Access checks](access/README.md) keep the session check before service and query errors.
- [Calls](spending.test.ts) check the original billing month, filters and budget totals.
- [History](spending-effects.test.ts) checks each observation and later settlement.
- [Current charges](current-effects.test.ts) check the latest amount and any disagreement
  between the records for one permit.
- [Examples](examples.ts) name the expected reports, replies and interruptions.
- [Refusals](refusal.ts) reject a response that reveals charge details after a failed read.

## How it connects

The tests request reports over HTTP from local stores, using page readers that cannot start
another model call or change a held amount.

The tests use a local event log, PostgreSQL and an isolated OpenFGA store.
They call Server over HTTP. The [page readers](../../../../../libs/models/spending/pages/README.md)
can read the data but cannot start another
model call or change the amount held for a permit.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/spending
```

# Spending reports

Follow a paid model call from the first reservation to its final recorded cost.
Compare the administrator’s report with the saved records and the rebuilt view.

## What it is responsible for

Check that a page belongs to the same caller, filters and generation as the previous
page. Recheck the reader’s membership after the database returns. Refuse the report
if permission has ended or the source cannot confirm a charge.

## Main files

- [Calls](../../spending.test.ts) check the original billing month, filters and budget totals.
- [History](../../spending-effects.test.ts) checks each observation and later settlement.
- [Current charges](../../current-effects.test.ts) check the latest amount and any disagreement
  between the records for one permit.
- [Examples](examples.ts) name the expected reports, replies and interruptions.
- [Refusals](refusal.ts) reject a response that reveals charge details after a failed read.

## How it connects

The tests use a local event log, PostgreSQL and an isolated OpenFGA store.
They call Server over HTTP. A report can read the data but cannot start another
model call or change the amount held for a permit.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/spending.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/spending-effects.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/current-effects.test.ts
```

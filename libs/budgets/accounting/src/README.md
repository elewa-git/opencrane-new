# Spending and change history

Trace a charge from the original reservation to the latest report.
An owner can see the saved decision and the latest spending information together.

## What it is responsible for

Keep the original decision visible when the latest accounting information
is unavailable. Show amounts in whole euro cents. Keep an uncertain charge
distinct from a confirmed release, even when both have a recorded amount of zero.

## Main files

- [accounting.ts](accounting.ts) updates the spending tables from the silo event log.
- [Accounting contracts](accounting.types.ts) define the required projection version,
  the shared read deadline and the rows expected from each transaction.
- [current-effects.ts](current-effects.ts) checks how reports affect each charge.
- [rebuild.ts](rebuild.ts) compares a fresh replay with the live tables before replacement.
- [accounting-progress.ts](accounting-progress.ts) checks the saved decision and its reservation.

## How it connects

[Projections](../../../projections/main/src/budgets/README.md) supplies the
table definitions and compares batches. The [actor](../../../models/main/src/budgets/actor.ts) records budget
events in NATS JetStream. Rebuilding the tables never requests another charge.

The [report readers](../../../models/spending/pages/README.md) ask for a bounded
page of calls, changes or current charges. Accounting returns the rows,
latest projection position and generation. [Server](../../../../apps/server/src/models/README.md)
checks permission after the read.

The [audit route](../../../../apps/server/src/audit/README.md) calls
`readAccountingProgress` before checking the reader's current access. Read
the call, its projection position and the rebuild generation together from
PostgreSQL. Use the same silo and permit as the saved record. The model budget
projection must have reached the call position. A whole page shares a two-second
deadline.

## How to run or test it

Run from the repository root with Docker, NATS and a disposable PostgreSQL
database in `PG_TEST_URL`.

```sh
nice -n 10 npx vitest run libs/models/main/test/accounting.test.ts apps/server/test/audit/audit-resolution.test.ts
nice -n 10 npx vitest run apps/server/test/budgets/spending/spending.test.ts \
  apps/server/test/budgets/spending/spending-effects.test.ts apps/server/test/budgets/spending/current-effects.test.ts
```

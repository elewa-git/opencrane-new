# Spending and change history

Trace a charge from the original reservation to the latest report.
An owner can see the saved decision and the latest spending information together.

## What it is responsible for

Keep the original decision visible when the latest accounting information
is unavailable. Show amounts in whole euro cents. Keep an uncertain charge
distinct from a confirmed release, even when both have a recorded amount of zero.

## Main files

- [accounting.ts](accounting.ts) updates the spending tables from the silo event log.
- [current-effects.ts](current-effects.ts) checks how reports affect each charge.
- [spending-page.ts](spending-page.ts) checks that a rebuild has not replaced the rows.
- [Page checks](../../../../spending/cursors/src/spending-position.validator.ts) verify the report, generation and last position.
- [Call pages](spending-calls-page.ts) preserve the [payer, assistant and month](../../../../spending/cursors/src/spending-calls-cursor.ts).
- [Recorded changes](spending-effects-page.ts) preserve the [permit filter](../../../../spending/cursors/src/spending-effects-cursor.ts).
- [Current charges](current-effects-page.ts) preserve the [page size](../../../../spending/cursors/src/current-effects-cursor.ts).
- [rebuild.ts](rebuild.ts) compares a fresh replay with the live tables before replacement.
- [accounting-progress.ts](accounting-progress.ts) checks the saved decision and its reservation.

## How it connects

[Projections](../../../../../projections/main/src/budgets/README.md) supplies the
table definitions and compares batches. The [actor](../actor.ts) records budget
events in NATS JetStream. Rebuilding the tables never requests another charge.

The [spending routes](../../../../../../apps/server/src/models/README.md) ask
for the next page. Each supplies [the silo, database and event store](../../../../../budgets/pages/src/budget-page.types.ts).
Calls need the latest event in the silo's budget stream.
Both effect reports include records from other streams and wait for the
projection to reach the latest position in the whole log. Each page shares
one two-second deadline. A continuation marks the last position shown.
Each report has a [separate signature](../../../README.robot.md#spending-page-continuations).
Server checks the reader’s permission before returning the page or a restart.

The [audit route](../../../../../../apps/server/src/audit/README.md) calls
`readAccountingProgress` before checking the reader's current access. Read
the call, its projection position and the rebuild generation together from
PostgreSQL. Use the same silo and permit as the saved record. The model budget
projection must have reached the call position. A whole page shares a two-second
deadline.

## How to run or test it

Run from the repository root with Docker, NATS and a disposable PostgreSQL
database in `PG_TEST_URL`.

```sh
nice -n 10 npx vitest run libs/models/main/test/accounting.test.ts apps/server/test/audit-resolution.test.ts
nice -n 10 npx vitest run apps/server/test/budgets/spending/spending.test.ts \
  apps/server/test/budgets/spending/spending-effects.test.ts apps/server/test/budgets/spending/current-effects.test.ts
```

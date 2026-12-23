# Accounting in change history

An owner can see a saved decision and the latest spending information together.

## What it is responsible for

Keep the original decision visible when the latest accounting information
is unavailable. Show amounts in whole euro cents. This check only reads data.

## Main files

- [accounting-progress.ts](accounting-progress.ts) checks the saved decision and its reservation.

## How it connects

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
nice -n 10 npx vitest run apps/server/test/audit-resolution.test.ts
```

# Spending page positions

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Spending reports](../../README.md) › [Spending report cursors](../README.md) › Spending page positions

**Reviewing model spending**

Choose the report filters → **Sign or check the place** → Fetch the next rows

Each spending report has its own filters, so a saved place must return to the report that
created it. This code signs the place for the next page and checks it before any reader
relies on it.

## What it is responsible for

Sign a position for the next report page and check it before the reader uses it.

## Main files

- [Calls](spending-calls-cursor.ts) keep the same paying group, assistant and month.
- [Recorded changes](spending-effects-cursor.ts) keep the same permit filter.
- [Current charges](current-effects-cursor.ts) keep the same page size.
- [The shared reader](spending-position.validator.ts) signs each page and checks its report,
  table version and row. Call this reader after choosing the filters for the report.

## How it connects

The page readers supply the secret, silo and checked query, then use the confirmed position
to continue.

The [readers](../../pages/README.md) supply the secret,
silo and checked query. An invalid position raises the report's restart error.
Server checks permission before replying.

### Business logic

- Call pages must keep the same paying group, assistant and month.
- Recorded changes must keep the same permit filter, and current charges must keep the same
  page size.
- An invalid position raises that report's restart error, and Server checks permission
  before replying.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the
repository root. No services are needed.

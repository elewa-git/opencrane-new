# Spending page positions

Read a saved page from the same spending report and silo.

## What it is responsible for

Sign a position for the next report page and check it before the reader uses it.

## Main files

- [Calls](spending-calls-cursor.ts) keep the same paying group, assistant and month.
- [Recorded changes](spending-effects-cursor.ts) keep the same permit filter.
- [Current charges](current-effects-cursor.ts) keep the same page size.
- [The shared reader](spending-position.validator.ts) signs each page and checks its report,
  table version and row. Call this reader after choosing the filters for the report.

## How it connects

The [readers](../../../main/src/budgets/accounting/README.md) supply the secret,
silo and checked query. An invalid position raises the report's restart error.
Server checks permission before replying.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the
repository root. No services are needed.

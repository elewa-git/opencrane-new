# Spending reports

Group the libraries that let an administrator browse recorded charges.

## What it is responsible for

Help an authorised reader continue a spending report. Keep the saved place
separate from the rules for charging a call or allowing a reader to see it.

## Main files

Start with [cursors](cursors/README.md) to see which filters have to stay
the same on later pages. The [page readers](pages/README.md) select
the public fields and check that the report is up to date.

## How it connects

The [Server routes](../../../apps/server/src/models/README.md) check current
access on every page. A cursor records where to continue in the spending tables
that workers build in PostgreSQL from the silo log.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the
repository root. These tests need no running services. Use the
[Server tests](../../../apps/server/test/budgets/spending/README.md) to
check a report against the spending tables.

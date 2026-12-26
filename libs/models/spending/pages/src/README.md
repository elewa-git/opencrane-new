# Reading the next spending page

Read one report at the saved place and return only the fields meant for its reader.

## What it is responsible for

Share one deadline across the event position and database queries. Refuse
to carry on with an old position when workers replace the report tables.

## Main files

- [spending-calls-page.ts](spending-calls-page.ts) selects reservations by payer, assistant and month.
- [spending-effects-page.ts](spending-effects-page.ts) lists saved changes in event order.
- [current-effects-page.ts](current-effects-page.ts) selects the latest charge and any disagreement.
- [spending-page.ts](spending-page.ts) checks that the table version is still current.

## How it connects

[Spending pages](../README.md) uses [cursors](../../cursors/README.md)
to verify the saved place and [accounting](../../../main/src/budgets/accounting/README.md)
to read the spending tables. Server checks current access after each read.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/models-spending-pages` from the root.

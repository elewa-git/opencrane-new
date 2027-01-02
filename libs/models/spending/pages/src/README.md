# Reading the next spending page

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Spending reports](../../README.md) › [Spending report pages](../README.md) › Reading the next spending page

**Reviewing model spending**

Verify the saved place → **Read the matching rows** → Select the public fields

Spending tables can be replaced while someone is halfway through a report. This code reads
one page from the saved place, confirms that the tables are still current and selects only
the fields meant for the reader.

## What it is responsible for

Share one deadline across the event position and database queries. Refuse
to carry on with an old position when workers replace the report tables.

## Main files

- [spending-calls-page.ts](spending-calls-page.ts) selects reservations by payer, assistant and month.
- [spending-effects-page.ts](spending-effects-page.ts) lists saved changes in event order.
- [current-effects-page.ts](current-effects-page.ts) selects the latest charge and any disagreement.
- [spending-page.ts](spending-page.ts) checks that the table version is still current.

## How it connects

Server calls these readers for each page and checks current access after each read.

[Spending pages](../README.md) uses [cursors](../../cursors/README.md)
to verify the saved place and [accounting](../../../../budgets/accounting/README.md)
to read the spending tables. Server checks current access after each read.

### Business logic

- Calls are selected by payer, assistant and month, while saved changes appear in event
  order.
- Current charges show the latest amount and any disagreement.
- One deadline covers the event position and the database queries.
- An old position is refused once workers replace the tables.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/models-spending-pages` from the root.

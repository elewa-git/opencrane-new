# Spending report fields

Check which filters and rows can cross the organisation's spending API.

## What it is responsible for

Keep reservation dates, recorded changes and current amounts separate.
Check all monetary amounts as whole euro cents.

## Main files

- [Queries](queries.ts) check each report's filters and set the page limit.
- [Responses](responses.ts) check each row and use the same limit for the reply.
- [Budget and charge choices](spending.types.ts) derive the results Web displays
  from the [recorded values](../../../../events/effects/src/effect-values.ts).
- [Report types](reports.types.ts) give Models the checked filters and public reply fields.

## How it connects

The [routes](../../../../../apps/server/src/models/README.md) select the correct
query and response. The [Models reader](../../../../models/main/src/budgets/accounting/README.md)
selects the rows and signs the next position.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/spending/test` from the root.
No database is needed.

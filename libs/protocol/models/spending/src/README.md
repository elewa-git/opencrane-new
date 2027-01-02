# Spending report fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Spending report contracts](../README.md) › Spending report fields

**Reviewing model spending**

Choose report filters → **Check the query and rows** → Return a page of results

A cost reserved in October may be charged or corrected later. This folder keeps reservation
dates, recorded changes and current amounts separate so each report answers the right
question. It checks both the requested filters and the returned rows.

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

Server routes select the matching query and response, while the Models reader selects rows
and signs the next page position.

The [routes](../../../../../apps/server/src/models/README.md) select the correct
query and response. The [Models reader](../../../../models/spending/pages/README.md)
selects the rows and signs the next position.

### Business logic

```mermaid
flowchart TD
  decision{"Does this report support the filter?"} -->|Yes| yesPath["Continue to the lookup"]
  decision -->|No| noPath["Reject the query"]
```

- Each report accepts only its supported filters.
- Amounts must be whole euro cents, and replies follow the same page limit as requests.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/spending/test` from the root.
No database is needed.

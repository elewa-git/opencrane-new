# Spending report contracts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Spending report contracts

**Reviewing model spending**

Choose a spending report → **Check its filters and rows** → Read a page of results

## What this is

An administrator may want to know what an assistant spent in October, how a charge changed
or what the latest amount is. Each question has its own report. This package checks the
filters going in and the public details coming back.

## Where it fits

Server routes check requests and replies here, Models reads the matching rows from
PostgreSQL, and Web uses the shared names for stops and outcomes.

The [Web stores](../../../../apps/web/state/models/spending/README.md) and
the [Protocol](../../README.md) checks use the same names for stopped work
and call outcomes. [History](../../record/history/README.md) shares the four
charge states with spending reports. The names for reported results and evidence come from
[Effects](../../../events/effects/README.md). Web can load these choices
without loading the report checks. The
[Server routes](../../../../apps/server/src/models/README.md) check the request
and reply. [Models](../../../models/spending/pages/README.md)
reads rows from the spending tables in PostgreSQL. The checks here run
in memory and give the caller no permission to read those tables.

```mermaid
flowchart LR
  server["apps/server<br/>spending routes"] -.-> contracts["Protocol spending<br/>queries and rows"]
  models["Models<br/>report readers"] -.-> contracts
  values["Spending choices<br/>stops and outcomes"] -.-> effects["Events<br/>call outcomes"]
  contracts -.-> effects
  web["apps/web<br/>budget and review forms"] -.-> values
  checks["Protocol<br/>budgets and change history"] -.-> values
  contracts -.-> values
  values -.-> zod
  contracts -.-> zod["Zod<br/>field checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is there a final amount?"} -->|Yes| yesPath["Show it, including zero"]
  decision -->|No| noPath["Mark it as missing"]
```

- The call cost report uses the month when the cost was reserved, even if the charge arrives
  the following month.
- The history gives every recorded change its own time and position.
- The current charge report shows the latest amount and flags disagreements between reports.
- A missing final amount is kept separate from a confirmed charge of zero.
- Replies contain only public fields and whole euro cents.
- These checks grant no permission, and Server checks access again after the lookup.

## What it is responsible for

- Name the budget stops, evidence and charge outcomes that Web displays.
- Check the page size and the filters each report supports.
- Limit each reply to public fields and whole amounts in euro cents.
- Keep the latest known position and table version with the returned rows.

## Processes it handles

An administrator asks for the calls an assistant made in October. The query
uses the month of the reservation, even if a charge arrived in November.
Server checks access again after the lookup.

The administrator opens the history of a permit. Each change has its own time
and position. The current charge report shows the latest amount and flags a
conflict when the reports disagree.

## How to run or test it

Run from the repository root with the workspace dependencies installed.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-spending
nice -n 10 npx vitest run libs/protocol/models/spending/test
```

Check a call query before asking Models for a page.

```ts
import { spendingCallsQuerySchema } from '@opencrane/protocol-models-spending/queries';

const filters = { month: '2026-10', limit: '5' };
const query = spendingCallsQuerySchema.parse(filters);
```

## Where to read more

See the [exact field rules](README.robot.md), [source guide](src/README.md),
[test examples](test/README.md) and [saved page positions](../../../models/spending/cursors/README.md).

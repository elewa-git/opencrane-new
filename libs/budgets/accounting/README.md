# Budget accounting

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Budget accounting

**Tracking AI spending**

Save a budget event → **Update the spending report** → Review the charge

## What this is

A provider or gateway may report usage after the month in which the call started. The Budget
writer works out the final charge from that usage and the saved price. This package ties a
late report to its original payer and month, and shows administrators every report and the
latest charge, even when reports disagree.

## Where it fits

[Ops](../../../apps/ops/README.md) runs this part of [Budgets](../README.md)
when new events arrive and when an operator rebuilds a silo.
[Replay](../replay/README.md) calculates the budget after each event.
[Projections](../../projections/main/src/budgets/README.md) creates the
indexes and compares rows. PostgreSQL stores a view that can be rebuilt
from the silo event log.

```mermaid
flowchart LR
  ops["Ops"] -.-> accounting["Budget accounting"]
  reports["Spending reports"] -.-> accounting
  server["Server audit"] -.-> accounting
  models["Models"] -.-> accounting
  accounting -.-> replay["Budget replay"]
  accounting -.-> projections["Projections"]
  accounting -->|updates spending tables| db["PostgreSQL"]
```

### Business logic

- Models checks the latest charge before resolving a dispute, and the audit route can still
  explain the saved decision during that check.

## What it is responsible for

- Keep charges in reservation order and show each separate report in the order it arrived.
- Compare the rebuilt tables with live spending before replacing them.
- Show whether a saved decision can be matched to a current charge.

## Processes it handles

[Report readers](../../models/spending/pages/README.md) ask for one page at a time.
[Server](../../../apps/server/src/models/spending/README.md) checks who may
see each page. The [audit route](../../../apps/server/src/audit/README.md)
can still explain the saved decision while a charge is being checked.
[Models](../../models/main/src/budgets/settlement/README.md) checks the latest
charge before resolving a dispute. Only the writer can record a new charge.

## How to run or test it

Run from the repository root with the [test services](../../models/main/README.robot.md#run-and-test)
and a disposable PostgreSQL database.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-accounting
nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/accounting.test.ts
```

To check a replay against the live tables, use the projection connection,
the read-only source of events and the operator’s logger.

```ts
import { rebuildBudgetProjection } from '@opencrane/budgets-accounting/rebuild';

const options = { verify: true };
const result = await rebuildBudgetProjection(db, source, logger, options);
```

## Where to read more

See the [source guide](src/README.md), [contracts](README.robot.md)
and [report tests](../../../apps/server/test/budgets/spending/README.md).

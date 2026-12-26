# Spending report pages

## What this is

Read one page of model calls, recorded changes or current charges for a silo.

A call can be paid for after the month in which it started. The calls
report keeps the original month. The changes report shows each update.
The current charges report shows the latest known amount for each call.

## Where it fits

Within [Models](../../README.md), the page readers run inside
[Server](../../../../apps/server/src/models/README.md).
They use [accounting](../../main/src/budgets/accounting/README.md) to
read tables that workers rebuild in PostgreSQL. A [cursor](../cursors/README.md)
remembers the last row shown. Server checks the reader's permission
again before returning a page or asking the reader to restart.

```mermaid
flowchart LR
  server["Server"] -.-> pages["Spending pages"]
  pages -.-> cursors["Spending cursors"]
  pages -.-> contracts["Report contracts"]
  pages -.-> accounting["Models accounting"]
  pages -->|checks saved position| log["Silo event log"]
  accounting -->|reads charges| database["PostgreSQL"]
  pages -->|checks table version| database
```

## What it is responsible for

- Match the saved position to the report and filters.
- Check that the spending tables cover the events needed for this page.
- Select the public fields and supply the next position if there are more rows.

## Processes it handles

A worker can rebuild the spending tables while an administrator reads
a report. Continuing at an old position could then skip or repeat rows.
The page reader detects the change and asks Server to restart the report.
Reading a page cannot change a charge or release money set aside for a call.

## How to run or test it

Run from the repository root with the [Server test services](../../../../apps/server/test/README.md).

```sh
nice -n 10 npm run typecheck -w @opencrane/models-spending-pages
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/spending
```

Supply the silo's database and store, a checked query and the signing secret
used for this report. Check current access before disclosing the result.

```ts
import { loadPage } from '@opencrane/models-spending-pages/calls';

const page = await loadPage(options, query, secret);
```

## Where to read more

See [the three readers](src/README.md), [deadlines and restart rules](README.robot.md),
[public report fields](../../../protocol/models/spending/README.md)
and [Server tests](../../../../apps/server/test/budgets/spending/README.md).

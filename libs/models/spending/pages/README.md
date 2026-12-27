# Spending report pages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Spending reports](../README.md) › Spending report pages

**Reviewing model spending**

Request a spending report → **Read one current page** → Continue or restart

## What this is

Administrators need to see what was spent, even when a call is paid for after the month in
which it started. These readers return one page of calls, recorded changes or current
charges. Each report answers a different question about the same spending.

## Where it fits

Server requests a page, checks the reader's permission again, then returns the result or
asks the reader to restart.

Within [Models](../../README.md), the page readers run inside
[Server](../../../../apps/server/src/models/README.md).
They use [accounting](../../../budgets/accounting/README.md) to
read tables that workers rebuild in PostgreSQL. A [cursor](../cursors/README.md)
remembers the last row shown. Server checks the reader's permission
again before returning a page or asking the reader to restart.

```mermaid
flowchart LR
  server["Server"] -.-> pages["Spending pages"]
  pages -.-> cursors["Spending cursors"]
  pages -.-> contracts["Report contracts"]
  pages -.-> accounting["Budget accounting"]
  pages -->|checks saved position| log["Silo event log"]
  accounting -->|reads charges| database["PostgreSQL"]
  pages -->|checks table version| database
```

### Business logic

```mermaid
flowchart TD
  decision{"Are the tables unchanged?"} -->|Yes| yesPath["Check access, then return the page"]
  decision -->|No| noPath["Restart the report"]
```

- The calls report keeps the month in which a call started.
- The changes report shows each update, and the current charges report shows the latest
  known amount for each call.
- The saved position must match the report and its filters.
- The spending tables must cover the events needed for the page.
- If workers rebuild the tables between pages, the report restarts because an old position
  could skip or repeat rows.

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

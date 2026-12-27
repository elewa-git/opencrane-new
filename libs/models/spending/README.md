# Spending reports

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Spending reports

**Reviewing model spending**

Open a spending report → **Continue from the saved place** → Read the next charges

An administrator reviewing recorded charges may need several pages to see them all. The
libraries grouped here remember where the reader stopped and fetch the next part of the same
report.

## What it is responsible for

Help an authorised reader continue a spending report. Keep the saved place
separate from the rules for charging a call or allowing a reader to see it.

## Main files

Start with [cursors](cursors/README.md) to see which filters have to stay
the same on later pages. The [page readers](pages/README.md) select
the public fields and check that the report is up to date.

## How it connects

Server uses them to answer each page request from spending tables that workers build from
the recorded events.

The [Server routes](../../../apps/server/src/models/README.md) check current
access on every page. A cursor records where to continue in the spending tables
that workers build in PostgreSQL from the silo log.

### Business logic

```mermaid
flowchart TD
  decision{"Does the reader still have access?"} -->|Yes| yesPath["Return the current page"]
  decision -->|No| noPath["Withhold the page"]
```

- Certain filters must stay the same from one page to the next.
- Server checks the reader's current access on every page, because a saved place only
  records where to continue.
- Rules for charging a call are kept separate from these libraries.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the
repository root. These tests need no running services. Use the
[Server tests](../../../apps/server/test/budgets/spending/README.md) to
check a report against the spending tables.

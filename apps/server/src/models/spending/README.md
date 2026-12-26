# Spending reports

Show owners and administrators how much a call cost and whether its charge changed.

## What it is responsible for

Check the organisation session and requested filters before reading a page.
After each read, check whether the caller still has permission. A caller who lost
access must see neither the page nor the reason a saved position stopped working.

## Main files

[The request handler](report.ts) checks access even when loading a page fails.
[The report types](report.types.ts) keep each reader with its filters,
public rows and reason to restart.

- [Call costs](spending.ts) can select the original month, paying group and assistant.
- [Saved changes](spending-effects.ts) show what was recorded for one permit or all permits.
- [Current charges](current-effects.ts) show the latest known amount for each permit.

## How it connects

[Server](../../server.ts) registers the three reports.
The [public contracts](../../../../../libs/protocol/models/spending/README.md)
check each query and response. The [page readers](../../../../../libs/models/spending/pages/README.md)
load the matching rows from PostgreSQL. [Public replies](../../integrations/integration-failure.ts)
turn each failure into a status without exposing the underlying error. A report cannot grant permission to spend.
[Budget choices](../README.md) keep their own rules for which recipients a caller can see.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/spending
```

# Models

Owners and admins use these routes to review spending, budget choices and call results.

## What it is responsible for

- Show the original payer and reported charge for each permit.
- List the recorded changes to a charge separately from its current value.
- Show calls by the UTC month when the organisation reserved their cost.
- List which groups and assistants can receive a spending limit.

## Main files

[Launch settings](launch/README.md) configure the private service process.
The routes below answer requests from the browser.

| File | What it does |
| --- | --- |
| [budget-choices.ts](budget-choices.ts) | Ask [Budgets](../../../../libs/budgets/choices/src/budget-choices.ts) which groups and assistants an administrator can give a spending limit. Check access before returning a page. |
| [Spending reports](spending/README.md) | Show call costs, saved changes and current charges to authorised readers. |

## How it connects

The [server](../../README.md) registers these requests. [Providers](../providers/README.md) manages provider accounts. [Admin](../../../../libs/admin/permissions/README.md) handles model grants, tool access and web destinations.

The [report readers](../../../../libs/models/spending/pages/README.md)
select public fields from the [spending tables](../../../../libs/models/main/src/budgets/accounting/README.md).
The [report contracts](../../../../libs/protocol/models/spending/README.md) check the query and each public row.
[Spending cursors](../../../../libs/models/spending/cursors/README.md)
check the saved position and tell Server when a report must start again. Server checks current Owner or Admin access after
every lookup, including a failed request for another page. A valid continuation
alone never gives a reader access.

### Not done here

The running models process starts in [models-main.ts](../models-main.ts), outside this folder. It starts the AI gateway and checks each call against permissions, tool rules and budgets.

Browse [all server entry points and request handlers](../README.md).

## How to run or test it

With the [Server test services](../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/spending
```

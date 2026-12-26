# Models

Owners and admins use these routes to review spending, budget choices and call results.

## What it is responsible for

- Returns bounded current effect states with original payers and reported charges.
- Returns bounded saved effect records separately from current effect state.
- Returns bounded call spending pages to current owners and admins, optionally by original UTC month.
- List which groups and assistants can receive a spending limit.

## Main files

[Launch settings](launch/README.md) configure the private service process.
The routes below answer requests from the browser.

| File | What it does |
| --- | --- |
| [budget-choices.ts](budget-choices.ts) | Ask [Budgets](../../../../libs/budgets/choices/src/budget-choices.ts) which groups and assistants an administrator can give a spending limit. Check access before returning a page. |
| [current-effects.ts](current-effects.ts) | Reads current effect pages and checks finance access. |
| [spending-effects.ts](spending-effects.ts) | Reads saved effect records and checks current finance access. |
| [spending.ts](spending.ts) | Reads call spending and checks current finance access. |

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

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/budgets/spending/spending.test.ts \
  apps/server/test/budgets/spending/spending-effects.test.ts apps/server/test/budgets/spending/current-effects.test.ts
```

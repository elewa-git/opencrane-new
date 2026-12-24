# Budget requests and replies

## What this is

Check spending limits, payer choices and the explanation for a stopped turn.
An administrator can choose a group or assistant and change its limit. A member
can see personal spending or find out why a request stopped.

## Where it fits

These [model contracts](../README.md) run in memory. The
[Web stores](../../../../apps/web/state/models/spending/README.md) check replies.
[Server](../../../../apps/server/src/models/README.md) checks who may read or change
a limit. [Models](../../../models/main/src/budgets/README.md) reads saved amounts.
Only the budget writer can record a change.

```mermaid
flowchart LR
  web["Web<br/>spending and account stores"] -.-> budgets["Budget checks<br/>limits and stops"]
  server["Server<br/>limits and chat routes"] -.-> budgets
  models["Models<br/>budget readers"] -.-> budgets
  budgets -.-> fields["Events<br/>payers, amounts and causes"]
  budgets -.-> spending["Spending<br/>stop and call states"]
```

## What it is responsible for

- Require an identifier for a paying group or assistant.
- Check the current limits and each page of available payers.
- Read the work and call details a participant may see after a stop.
- Keep a member's own monthly spending separate from the organisation's totals.

## Processes it handles

An administrator opens a payer list. An older group can appear with an
identifier the editor cannot save. Server checks the identifier and the
saved sequence again before asking the writer to change the limit.

If a turn stops, a participant can see why without receiving private call
amounts. The account page can request a separate monthly summary.

## How to run or test it

Run these checks at the repository root after installing workspace dependencies.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-budgets
nice -n 10 npx vitest run libs/protocol/models/budgets/test
```

Check a request for the first page of assistant limits.

```ts
import { budgetChoicesQuerySchema } from '@opencrane/protocol-models-budgets';

const filters = { kind: 'assistant', limit: '5' };
const query = budgetChoicesQuerySchema.parse(filters);
```

## Where to read more

See the [exact fields](README.robot.md), [source guide](src/README.md),
[stop examples](test/README.md) and [spending reports](../spending/README.md).

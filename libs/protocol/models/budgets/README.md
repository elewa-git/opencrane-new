# Budget requests and replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Budget requests and replies

**Managing spending limits**

Choose who pays → **Check the limit or stop** → Save it or explain it

## What this is

An administrator may need to change the spending limit for a group or an assistant. A member
may want to see their own spending or find out why a request stopped. These checks set out
the details each request and reply should contain.

## Where it fits

The Web stores check replies with them, while Server decides who may read or change a limit
and Budgets reads the saved amounts.

These [model contracts](../README.md) run in memory. The
[Web stores](../../../../apps/web/state/models/spending/README.md) check replies.
[Server](../../../../apps/server/src/models/README.md) checks who may read or change
a limit. [Budget limits](../../../budgets/limits/README.md) verifies signed requests.
Only the budget writer can record a change.

```mermaid
flowchart LR
  web["Web<br/>spending and account stores"] -.-> budgets["Budget checks<br/>limits and stops"]
  server["Server<br/>limits and chat routes"] -.-> budgets
  models["Models<br/>budget readers"] -.-> budgets
  budgets -.-> fields["Events<br/>payers, amounts and causes"]
  budgets -.-> spending["Spending<br/>stop and call states"]
```

### Business logic

- Every paying group or assistant needs an identifier.
- An older group may appear in the list with an identifier the editor cannot save.
- Server checks the identifier and saved sequence again before asking the budget writer,
  which alone can record a change.
- A participant can see why a turn stopped without receiving private call amounts.
- A member's monthly spending stays separate from the organisation's totals.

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

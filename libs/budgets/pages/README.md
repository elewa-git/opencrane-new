# Budget pages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Budget pages

**Viewing AI spending**

Save a budget snapshot → **Read the budget page** → Show limits and charges

## What this is

People need to see their spending without waiting for every charge since installation to be
recalculated. This package reads a checked copy of the budget from one point in time. It can
also add newer events when a page needs the current balance.

## Where it fits

Within [Budgets](../README.md), this reader sits between Server and the
[spending projection](../accounting/README.md).
The projection stores a snapshot in PostgreSQL. For a current balance,
the reader can apply newer events in memory using [Replay](../replay/README.md).

```mermaid
flowchart LR
  chat["Chat updates"] -.-> pages["Budget pages"]
  settings["Spending settings"] -.-> pages
  pages -->|reads snapshot| database["PostgreSQL"]
  pages -.-> events["Event Store"]
  pages -.-> replay["Budget replay"]
  pages -.-> member["Member budget contract"]
  pages -.-> scope["Budget scopes"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the caller supply the event store?"} -->|Yes| yesPath["Add later changes"]
  decision -->|No| noPath["Use saved snapshot"]
```

- The saved budget must exist and match the expected shape before it is used.
- Members see their own charges by model for the current month, with the tightest limit that
  applies to their assistant's work.
- A missing limit is shown differently from a limit of zero.

<details>
<summary>Technical details</summary>

Read a silo’s spending limits and charges from its last checked budget snapshot.

A snapshot is a copy of the budget at one position in the event log.
A page can show spending without replaying every charge since installation.

</details>

## What it is responsible for

- Check that the saved budget exists and matches the expected shape.
- Apply later events only when the caller supplies the event store.
- Describe the inputs shared by the spending reports and payer list.
- Show each member their own charges by model and the monthly limit for their assistant.

## Processes it handles

[Chat](../../../apps/server/src/chat/live/context-live.ts) reads the saved budget.
[The member summary](src/member-budget.ts) selects the signed-in member's
calls for the current month and applies the tightest limit for that work.
[Budget scopes](../../events/fields/src/budget.types.ts) distinguish an assistant
limit from the group limit. The [reply](../../protocol/models/budgets/src/member-budget.ts) distinguishes
a missing limit from a limit of zero.

[Spending settings](../../../apps/server/src/integrations/routes.ts) also
asks for later changes, so a delayed projection cannot hide a new charge.
Neither path writes a snapshot. Server decides which fields the member may see.

## How to run or test it

Run these checks from the repository root. The replay test uses disposable
PostgreSQL and NATS services.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-pages
nice -n 10 npx vitest run libs/budgets/pages/test
nice -n 10 npx vitest run apps/ops/test/replay/replay.test.ts -t 'legacy budget projections'
```

Use the existing database and the authenticated silo. Supply the event
store to include changes since the last saved snapshot.

```ts
import { readBudget } from '@opencrane/budgets-pages';

const saved = await readBudget(database, silo);
const current = await readBudget(database, silo, store);
```

## Where to read more

Read the [source guide](src/README.md), [tests](test/README.md), [deadline rules](README.robot.md)
and [Server routes](../../../apps/server/src/models/README.md).

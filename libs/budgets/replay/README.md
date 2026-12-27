# Budget replay

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Budget replay

**Controlling AI spending**

Read saved budget events → **Rebuild holds and charges** → Check the next request

## What this is

An interrupted call may still cost money. Budget replay works through the saved events and
keeps money on hold until an outcome settles or releases it. A replacement writer can then
resume without giving the same money to a second call.

## Where it fits

Within [Budgets](../README.md), the [writer](../../models/main/src/budgets/actor.ts)
and [accounting](../accounting/README.md) use these
functions for live changes and recovery. They supply the records in stream
order. Replay works in memory and never connects to NATS or PostgreSQL.

```mermaid
flowchart LR
  writer["Budget writer"] -.-> replay["Budget replay"]
  accounting["Spending projection"] -.-> replay
  replay -.-> reservations["Reservations · call and payer"]
  replay -.-> checks["Budget events"]
  replay -.-> fields["Event fields · payer and record names"]
  replay -.-> prices["Model pricing"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Has a saved outcome settled or released the hold?"} -->|Yes| yesPath["Stop holding the money"]
  decision -->|No| noPath["Keep the money held"]
```

- Replay starts from an empty budget or a checked snapshot, then applies each event once in
  its saved order.
- A reservation holds the quoted amount, and a later charge must match the saved call and
  its price list.
- Money spent and money still on hold both count when another request is checked.
- The caller decides who may change a limit and saves accepted changes, while replay cannot
  grant access or contact a provider.

<details>
<summary>Technical details</summary>

Rebuild spending limits, holds and charges from the saved events in one silo.

An interrupted call may still cost money. Replay keeps its hold until a saved
outcome settles it or releases it. This lets a replacement writer resume
without giving the same money to a second call.

</details>

## What it is responsible for

- Apply changes to limits, amounts held and amounts spent in save order.
- Verify a reported charge against the saved call and tariff.
- Identify work affected by a spending stop and report current totals.

## Processes it handles

Start with an empty budget or a checked snapshot. Apply each event once,
using its saved sequence. A reservation holds the quoted amount. A later
charge names that reservation and supplies the outcome or usage. When the
writer checks another request, both spending and remaining holds count.

The caller decides who may change a limit and saves any accepted change.
Replay itself cannot grant access or send a call to a provider.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-replay
nice -n 10 npx vitest run libs/budgets/replay/test
```

A writer starts recovery with an empty budget when it has no saved snapshot.

```ts
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import { budgetSummary } from '@opencrane/budgets-replay/totals';

const state = emptyBudget();
const summary = budgetSummary(state);
```

## Where to read more

Read the [replay rules](README.robot.md), [source guide](src/README.md) and
[receipt examples](test/README.md). [Pricing](../../models/pricing/README.md)
explains the difference between token units and rounded euro cents.

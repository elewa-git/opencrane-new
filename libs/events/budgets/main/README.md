# Budget events

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Budget events](../README.md) › Main

**Checking spending limits and charges**

Read a saved budget record → **Check its limit, stop or charge** → Use it to rebuild spending

## What this is

An allowance limits what one turn and its child calls can spend. A ceiling limits spending
across a silo, a paying group or an assistant. Both are recorded in whole euro cents. These
checks keep the records readable so that replay can explain what was spent and why work
stopped. The budget writer decides whether a call can proceed, and these checks cannot
reserve money or approve a call.

## Where it fits

These checks belong to [Budget events](../README.md). The
[budget writer](../../../models/main/src/budgets/actor.ts) decides whether a
call can proceed. It appends the result to the silo's budget stream. The
[budget definitions](../records/src/budget-events.ts) and readers of that stream
use the same checks on each record.

This library runs in memory. It has no server, database or account credentials.
Importing a validator cannot reserve money or authorise a model call.

```mermaid
flowchart LR
  writer["Budget writer<br/>one per silo"] -.-> budgets["Budget events<br/>record checks"]
  registry["Events<br/>registry and replay"] -.-> budgets
  budgets -.-> fields["Fields<br/>identifiers and cents"]
  budgets -.-> usage["Model usage<br/>price table and counts"]
```

### Business logic

- When a ceiling stops work, the record names the limit, the period and the affected turn so
  that a later refusal can refer to the same stop.
- A settlement records the final cost of a call, so replay can tell a charge from a call
  that never left the silo.
- Earlier records without provider or retry details remain readable.

## What it is responsible for

- Check the allowance shared by a turn and its child calls.
- Check which ceiling stopped work, the affected turn and the period involved.
- Check the final cost of a call and any evidence of model usage.

## Processes it handles

A new turn gets a root identifier. Each call charged to that root can use
the remaining allowance. If a limit prevents further work, the writer records
the reason. A later refusal can refer to the same stop.

The [reservation checks](../records/src/budget-reservations.ts) also need the
provider selected for the turn. When a call finishes, a settlement records
what it cost. Replay can then distinguish a charge from a call that never left
the silo.

## How to run or test it

Check a silo-wide limit before accepting it for replay.

```ts
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';

const saved = { scope: 'global', ceilingCents: 5000, setBy: 'admin' };
const limit = budgetCeilingSetDataSchema.parse(saved);
```

Run these checks from the repository root. The examples include earlier
records that have no provider or retry details.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-budgets
nice -n 10 npx vitest run --maxWorkers=1 libs/events/budgets/main/test
nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test/budget-receipts.test.ts
```

## Where to read more

- [Stop examples](test/README.md) show how replay checks a refusal.
- [Source guide](src/README.md) lists the direct imports and their responsibilities.
- [Record formats](README.robot.md) explains which older records remain valid.
- [Budget writer](../../../models/main/src/budgets/README.md) describes the spending rules.
- [Event catalogue](../../../../docs/architecture/events.md) lists the effects of each event.

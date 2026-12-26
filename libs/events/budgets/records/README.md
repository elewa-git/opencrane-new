# Budget records

## What this is

Check reservations against the selected provider and register the budget events for replay.
A saved reservation identifies the paying group and assistant. A dispatch record
links one permitted send to the chosen model and price table.

## Where it fits

This part of [Budget events](../README.md) runs in memory.
The [budget writer](../../../models/main/src/budgets/actor.ts) checks a reservation before
it writes to the silo's stream. [Replay](../../../budgets/replay/README.md) uses the same
checks to read it back. The [registry](../../main/src/registry.ts) includes the definitions
for the whole budget stream.

```mermaid
flowchart LR
  writer["Budget writer"] -.-> records["Budget records"]
  replay["Budget replay"] -.-> records
  registry["Event registry"] -.-> records
  records -.-> limits["Spending checks"]
  records -.-> provider["Provider choice"]
  records -.-> fields["Event fields and definitions"]
```

## What it is responsible for

- Check the [reservation and dispatch](src/budget-reservations.ts) for one model request.
- Register [examples and checks](src/budget-events.ts) for spending, limits and stops.
- Leave permission, sending and payment to the services that own them.

## Processes it handles

A saved model request can identify a provider and the position of the event that
selected it. Replay rejects a partial selection and accepts older records without
either field. This lets a silo read old calls after changing provider.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-budgets-records
nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test/budget-receipts.test.ts
nice -n 10 npm run check:events
```

Read a reservation without a model request.

```ts
import { budgetReservedDataSchema } from '@opencrane/events-budgets-records/reservations';

const saved = {
  reservationId: 'r1', permitId: 'p1', amountCents: 0,
  payingGroupId: 'team1', assistantId: 'assistant1',
};
const reservation = budgetReservedDataSchema.parse(saved);
```

## Where to read more

- [Record contracts](README.robot.md) lists the fields and compatibility rules.
- [Source guide](src/README.md) links the checks to their dependencies.
- [Event catalogue](../../../../docs/architecture/events.md) describes the effects of each event.

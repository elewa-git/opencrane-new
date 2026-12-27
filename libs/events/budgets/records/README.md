# Budget records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Budget events](../README.md) › Budget records

**Checking model call reservations**

Draft reservation or dispatch → **Validate payer and provider link** → Save or replay budget stream

## What this is

The budget writer needs a clear record of who will pay for a model call and which call was
allowed to go out. A reservation names the paying group and assistant. A dispatch record
links one permitted send to its model and price table. These checks keep both records
readable during replay, alongside registered definitions for the other budget events. Other
services remain responsible for permission, sending and payment.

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

### Business logic

- A saved provider choice must include both the provider and the position of the event that
  selected it.
- Older records may leave out both provider fields, so past calls remain readable after a
  silo changes provider.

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

# Budget reservations

## What this is

Check the saved call, payer and charge for a budget reservation.

The writer can restart before a provider reports the final cost. A saved
reservation ties that report to the original call, even if someone has since
changed the default payer.

## Where it fits

Within [Budgets](../README.md), the [Budget app](../../../apps/budget/README.md)
runs the writer for a silo.
Its [writer](../../models/main/src/budgets/actor.ts) and the
[replay checks](../replay/README.md) use these same rules in memory.
The caller supplies the saved record. This package never opens the event
store, contacts a provider or changes a balance.

```mermaid
flowchart LR
  writer["Budget writer"] -.-> holds["Reservations"]
  replay["Budget replay"] -.-> holds
  holds -.-> events["Events · call, usage, costs and settlement outcomes"]
```

## What it is responsible for

- Read a saved hold and its original payer.
- Check whether a call recorded the provider and settings it used.
- Refuse a send if the paid call has no open, matching reservation.
- Read the amount, measured use and outcome on a later receipt.

## Processes it handles

Older calls can omit the payer inside the call details. In that case, read
the group recorded on the hold. If the two values disagree, the hold still
identifies the group that agreed to pay. Replay decides how a receipt
affects the total.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-reservations
nice -n 10 npx vitest run libs/budgets/replay/test
```

After selecting a reservation from the right silo, read the payer from
the saved hold.

```ts
import { readReservation } from '@opencrane/budgets-reservations';

const hold = readReservation(event);
const payer = hold.call.payingGroupId;
```

## Where to read more

See the [source guide](src/README.md), [exact fields](README.robot.md)
and [budget record checks](../../events/budgets/README.md).

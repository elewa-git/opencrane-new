# Checking a model charge

Use the original call to check the price and compare reports for the same permit.

## What it is responsible for

Keep the saved charge and its token counts together. Let the caller distinguish
a repeat from a correction, even when both amounts round to the same cent.

## Main files

[usage.ts](usage.ts) gives the Gateway reader one way to report provider usage
under the current lease. The reader records tool outcomes and denials itself.
[settlement-amount.ts](settlement-amount.ts) checks observations and resolutions.
It also chooses an event ID when a new report must be saved.

## How it connects

The [budget actor](../../../models/main/src/budgets/actor.ts) loads saved
reports and records the result. [Model pricing](../../../models/pricing/README.md)
supplies the tariff. [Replay](../../replay/README.md) supplies the reservation
and the units for comparing exact charges. The checker never sends a provider
request or writes to the event log.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-settlement` from the
repository root. Follow the [fixture instructions](../README.robot.md#verification)
for the actor, recovery and transport cases.

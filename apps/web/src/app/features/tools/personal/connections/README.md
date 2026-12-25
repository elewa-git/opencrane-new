# Saved connections

Inspect an account and review what will happen if the member revokes it.

## What it is responsible for

Show saved profiles for the selected tool. Keep keyboard focus inside the review dialog and
return it to the opening control after cancellation.

## Main files

The [account list](tool-connections.component.ts) opens the review in the [connections
template](tool-connections.component.html).

## How it connects

The [connection store](../../../../../../state/tools/personal/connections/tool-connections.store.ts) checks the
profile version and follows the original reference after a lost reply. The [key
controls](../credentials/README.md) handle new credentials and assistant choices.

## How to run or test it

Run the [profile tests](tool-connections.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).

# Tool choice checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Personal tool permissions](../README.md) › Tool choice checks

**Choosing how an assistant uses tools**

Choose a tool setting → **Compare it with the administrator's rule** → Apply the result to the next request

A personal tool setting matters only when it is read alongside the administrator's rule.
These definitions check the saved choice and work out which of the two is stricter. The
result affects the assistant's next request.

## What it is responsible for

Keep the member and server on the saved record. Apply the stricter of the two rules.

## Main files

[Tool permissions](tool-permissions.ts) defines the saved fields and compares the modes.

## How it connects

The [catalogue](../../catalogue/src/modes.ts) defines the modes.
The [tool reader](../../../../tools/offers/src/turn-tool-readers.ts) checks both rules.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

# Tool choice checks

Check a saved choice and determine how it affects the next request.

## What it is responsible for

Keep the member and server on the saved record. Apply the stricter of the two rules.

## Main files

[Tool permissions](tool-permissions.ts) defines the saved fields and compares the modes.

## How it connects

The [catalogue](../../catalogue/src/modes.ts) defines the modes.
The [tool reader](../../../../tools/catalogue/src/policy/turn-tool-readers.ts) checks both rules.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

# Model grant fields

Check the values the model editor can show and the changes it sends.

## What it is responsible for

Keep each recipient with its grant, the recorded change and the progress of the readers.

## Main files

[Model access](model-access.ts) checks searches, commands, receipts and progress.
[Reply types](model-access.types.ts) follow the grant and candidate checks.

## How it connects

[Grant events](../../../../events/grants/README.md) define recipients and actions.
[Receipts](../../../record/receipts/README.md) distinguish a saved change from a visible one.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

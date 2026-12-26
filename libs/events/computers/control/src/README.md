# Desktop control records

Keep saved permission to send input separate from a request to watch a desktop.

## What it is responsible for

Describe a pause, its receipt, the resulting control lease and proof of closure.

## Main files

[Control](control.ts) checks saved events. [Stop proof](stop-proof.ts) names
the messages that the Computer and Server exchange before control can start.

## How it connects

The [registry](../../../main/src/registry.ts) loads the event definitions.
The Computer image includes only the stop values and checks its installed copy.

## How to run or test it

Run the [control checks](../README.md#how-to-run-or-test-it) from the repository root.

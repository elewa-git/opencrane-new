# Limiting Memory writes

Reserve room for a command and validate its request after the caller checks permission.

## What it is responsible for

Track each member’s active and waiting writes in one process. Keep the
request body private until the command asks to read it.

## Main files

- [Admission](admission.ts) reserves a place and returns a release function.
- [Input checks](command-input.ts) apply the path and body validators.
- [Input types](command-input.types.ts) describe direct values and readers.

## How it connects

[Commands](../../changes/src/README.md) manage the reservation and decide
when to request input. [Protocol](../../../protocol/memory/changes/README.md)
defines the target of a correction or deletion.

## How to run or test it

Run the [input and queue tests](../test/README.md) and the
[package type check](../README.md#how-to-run-or-test-it).

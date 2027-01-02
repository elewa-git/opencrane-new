# Limiting Memory writes

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Admitting a Memory write](../README.md) › Limiting Memory writes

**Saving or correcting a fact**

Caller asks to write → **Hold a place, validate input** → Command records the change

A busy moment can bring many Memory writes at once. This code tracks each member's active
and waiting writes in one process, and keeps the request body private until the command asks
to read it.

## What it is responsible for

Track each member’s active and waiting writes in one process. Keep the
request body private until the command asks to read it.

## Main files

- [Admission](admission.ts) reserves a place and returns a release function.
- [Input checks](command-input.ts) apply the path and body validators.
- [Input types](command-input.types.ts) describe direct values and readers.

## How it connects

Memory commands manage the reservation, decide when to request the input and release the
place afterwards.

[Commands](../../changes/src/README.md) manage the reservation and decide
when to request input. [Protocol](../../../protocol/memory/changes/README.md)
defines the target of a correction or deletion.

### Business logic

- A second write by the same member to the same scope is refused as busy.
- The path and body must pass their validators, whether the input arrives directly or
  through a reader.

## How to run or test it

Run the [input and queue tests](../test/README.md) and the
[package type check](../README.md#how-to-run-or-test-it).

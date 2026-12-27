# Fact changes and cleanup

Distinguish a change to a fact from the worker's confirmation of removal.

## What it is responsible for

Give the same meaning to each event name when saving and replaying it.

## Main files

[Memory changes](memory-changes.ts) names writes, corrections, requests to
forget and cleanup receipts. It also lists the reasons for replacing a saved fact.

## How it connects

The [event registry](../../../main/src/registry.ts) and
[cleanup worker](../../../../memory/cleanup/README.md) read the names directly.
The module has no runtime dependencies.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).

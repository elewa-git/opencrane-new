# Fact changes and cleanup

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Memory event checks](../../README.md) › [Memory change events](../README.md) › Fact changes and cleanup

**Updating or forgetting saved facts**

Choose the matching event name → **Save the change or receipt** → Recognise the name on replay

A request to forget a fact is different from proof that its old content has been removed, so
each needs its own event name. This source folder defines the names for writes, corrections,
forget requests and cleanup receipts. It also lists the reasons for replacing a fact, so
code that saves a change and code that replays it can use the same meanings.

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

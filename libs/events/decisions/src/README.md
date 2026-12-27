# Decision event names

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Permission and tool dispatch records](../README.md) › Decision event names

**Defining decision and dispatch records**

List routes and outcomes → **Check decision and credential fields** → Link checks to registry examples

The registry and the chat reader must use the same event names. Each name tells the reader
which fields to check. If the names differed, the reader could check the wrong fields and
mistake a permission for a permit being used.

## What it is responsible for

Identify each kind of record and check the decision fields before the
registry accepts a saved change.

## Main files

- [Decision names](decision-event.ts) lists routes, outcomes and the reason to ask for approval.
- [Recorded decisions](decision-recorded.ts) checks the outcome, call ID and credential release.
- [Event definitions](decision-events.ts) links these checks to registry examples.

## How it connects

The [registry](../../main/src/registry.ts) and [chat reader](../../../protocol/chat/feed/src/feed.ts)
import these values directly. This module needs no running service.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

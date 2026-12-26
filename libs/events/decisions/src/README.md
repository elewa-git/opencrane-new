# Decision event names

Readers and writers must agree on which rows describe a decision or a dispatch.

## What it is responsible for

Identify each kind of record and check the decision fields before the
registry accepts a saved change.

## Main files

- [Decision names](decision-event.ts) lists routes, outcomes and the reason to ask for approval.
- [Recorded decisions](decision-recorded.ts) checks the outcome, call ID and credential release.
- [Event definitions](decision-events.ts) links these checks to registry examples.

## How it connects

The [registry](../../main/src/registry.ts) and [chat reader](../../../protocol/main/src/chat.ts)
import these values directly. This module needs no running service.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

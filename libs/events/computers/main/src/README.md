# Computer record validators

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Computer events](../../README.md) › [Computer lifecycle and profiles](../README.md) › Computer record validators

**Checking saved Computer records**

Receive a saved Computer event → **Run the matching record validator** → Return checked fields to replay

Readers need to understand a Computer's history even when that Computer is not running. Four
modules here check changes to its state, its image and built-in tools, earlier changes of
control and child turns. The child turn checks also cover which conversation data the turn
can use and the evidence for its final outcome.

## What it is responsible for

Check saved lifecycle changes, tool profiles, delegated turns and earlier changes of control.

## Main files

- [Delegation](delegation.ts) checks a child turn, which conversation data it
  can use and the evidence for its final outcome.
- [Lifecycle](lifecycle.ts) names claims, readiness and retirement and checks each record.
- [Takeover](takeover.ts) accepts the earlier start and end records.
- [Toolset](toolset.ts) names the built-in tools and checks the image, inventory and settings.

## How it connects

The [registry](../../../main/src/registry.ts) and [Computer events](../../../main/src/bridge-events.ts)
use these checks. Identifiers and digests come from [Fields](../../../fields/README.md).

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) at the root of the repository.

# Computer record validators

Keep the fields used to record a Computer and its profile independent of the running service.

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

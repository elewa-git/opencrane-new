# Computer record validators

Keep the fields used to record a Computer and desktop access independent of the running service.

## What it is responsible for

Check saved lifecycle changes, tool profiles and the records of desktop access.

## Main files

- [Lifecycle](lifecycle.ts) names claims, readiness and retirement and checks each record.
- [Views](views.ts) checks read-only desktop sessions, stops and refused attempts.
- [View reason types](views.types.ts) give Server the choices accepted during replay.
- [Takeover](takeover.ts) accepts the earlier start and end records.
- [Toolset](toolset.ts) checks the image, program inventory and built-in tool settings.

## How it connects

The [registry](../../../main/src/registry.ts) and [Computer events](../../../main/src/bridge-events.ts)
use these checks. Identifiers and digests come from [Fields](../../../fields/README.md).

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) at the root of the repository.

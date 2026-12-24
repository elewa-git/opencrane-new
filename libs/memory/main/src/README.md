# Access to saved facts

The [Memory package](../README.md) checks who may use each collection of saved facts.

## What it is responsible for

Resolve the owner and check rights before Server returns text or prepares a change.

## Main files

- [access.ts](access.ts) checks current ownership, membership and grants.
- [tool-context.ts](tool-context.ts) checks which turn and request the gateway signed.
- [access.types.ts](access.types.ts) describes each scope and the connections a caller supplies.
- [memory-history.ts](memory-history.ts) reuses events up to a given position.
- [memory-lineage.ts](memory-lineage.ts) checks a fact and the revisions it relies on.
- [memory-context-fold.ts](memory-context-fold.ts) rebuilds the facts recorded for a turn.
- [memory-timing.ts](memory-timing.ts) measures these reads without logging private text.
- [tool-reply.types.ts](tool-reply.types.ts) keeps private tool results in a single structured field.
- [operations.ts](operations.ts) reports fixed refusal reasons and elapsed time without private text.
- [operations.types.ts](operations.types.ts) lists the reasons safe to include in a log.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) passes the requester and scope.
[People](../../../people/README.md) checks membership. [Permission](../../../authz/README.md)
checks grants against OpenFGA.

## How to run or test it

Follow the [package checks](../README.robot.md#tests) from the repository root.

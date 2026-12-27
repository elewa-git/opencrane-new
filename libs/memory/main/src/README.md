# Access to saved facts

The [Memory package](../README.md) checks who may use each collection of saved facts.

## What it is responsible for

Resolve the owner and check rights before Server returns text or prepares a change.

## Main files

- [access.ts](access.ts) checks current ownership, membership and grants.
- [access.types.ts](access.types.ts) describes each scope and the connections a caller supplies.
- [permissions.ts](permissions.ts) names each purpose and the read and write grants it needs.
- [memory-history.ts](memory-history.ts) reuses events up to a given position.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) passes the requester and scope.
The [request verifier](../../tools/README.md) checks the turn and request before a tool call.
[Operation logs](../../operations/README.md) record how long the access checks take.
[People](../../../people/README.md) checks membership. [Permission](../../../authz/README.md)
checks grants against OpenFGA.

## How to run or test it

Follow the [package checks](../README.robot.md#tests) from the repository root.

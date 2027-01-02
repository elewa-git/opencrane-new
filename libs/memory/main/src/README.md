# Access to saved facts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory access and saved facts](../README.md) › Access to saved facts

**Checking access to saved facts**

Receive a requester and collection → **Find the owner and check rights** → Tell Server whether to continue

Every collection of saved facts has an owner, such as a person or a group. The code here
works out who that is and whether the requester has the right grants for the task. These
checks finish before Server returns text or prepares a change.

## What it is responsible for

Resolve the owner and check rights before Server returns text or prepares a change.

## Main files

- [access.ts](access.ts) checks current ownership, membership and grants.
- [access.types.ts](access.types.ts) describes each scope and the connections a caller supplies.
- [permissions.ts](permissions.ts) names each purpose and the read and write grants it needs.
- [memory-history.ts](memory-history.ts) reuses events up to a given position.

## How it connects

Server passes in the requester and scope, then uses the result to continue or refuse.

[Server](../../../../apps/server/src/memory/README.md) passes the requester and scope.
The [request verifier](../../tools/README.md) checks the turn and request before a tool call.
[Operation logs](../../operations/README.md) record how long the access checks take.
[People](../../../people/README.md) checks membership. [Permission](../../../authz/README.md)
checks grants against OpenFGA.

### Business logic

- Each purpose has its own read and write grants, so permission for one task may be
  insufficient for another.

<details>
<summary>Technical details</summary>

The [Memory package](../README.md) checks who may use each collection of saved facts.

</details>

## How to run or test it

Follow the [package checks](../README.robot.md#tests) from the repository root.

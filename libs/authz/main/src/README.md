# Permission implementation

The server needs to know who may read or change each resource. This code asks OpenFGA, the
permissions service, and keeps its relationships up to date.

## What it is responsible for

Translate membership and routine changes into relationships, check access and rebuild those
relationships from saved events when needed.

## Main files

- [Checks](checks/README.md) check membership, model grants and tool access.
- [`client.ts`](client.ts) connects to OpenFGA and loads the permission rules.
  Tests import `@opencrane/authz/client` to check access while the test store
  lacks a receipt for a saved change.
- [`members.ts`](members.ts) handles changes to membership.
- [`routines.ts`](routines.ts) tracks access to routines.
- [`rebuild.ts`](rebuild.ts) reconstructs the permission data.

## How it connects

The [model](../model/README.md) defines which relationships grant access.
[Authentication](../../../auth/README.md) establishes who is asking.

See the [authz guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/authz/main
```

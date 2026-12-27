# Permission implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Authz (permissions)](../README.md) › Permission implementation

**Updating and checking access**

Load the permission rules → **Apply saved changes to OpenFGA** → Answer access checks

Services need live answers about who may read or change a resource, and OpenFGA must stay
aligned with saved events. This source folder holds the runtime code that connects to
OpenFGA, applies membership and routine updates, checks grants and rebuilds permission data.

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

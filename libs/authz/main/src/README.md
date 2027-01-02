# Permission implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Authz (permissions)](../README.md) › Permission implementation

**Updating and checking access**

Load the permission rules → **Apply saved changes to OpenFGA** → Answer access checks

Services need live answers about who may read or change a resource, and OpenFGA must stay
aligned with saved events. This source folder holds the code that connects to OpenFGA,
applies membership and routine updates, checks access and rebuilds permission data.

## What it is responsible for

Translate membership and routine changes into relationships, check access and rebuild those
relationships from saved events when needed.

## Main files

- [`client.ts`](client.ts) connects to OpenFGA and loads the permission rules.
  Tests import `@opencrane/authz/client` to check access while the test store
  lacks a receipt for a saved change.
- [`members.ts`](members.ts) applies member relationships and checks access in the bound silo.
- [`routines.ts`](routines.ts) checks saved routine facts before permissions. Its result
  never authorises execution.
- [`routine-permissions.infra.ts`](routine-permissions.infra.ts) writes a routine's owner to OpenFGA.
- [`routine-history.logic.ts`](routine-history.logic.ts) replays saved routine events in order.
- [`rebuild.ts`](rebuild.ts) reconstructs the permission data. Stop access checks and the
  OpenFGA worker before using the binding it returns.
- [models](models/README.md) — Describe the data these files pass around

## How it connects

The [model](../model/README.md) defines which relationships grant access.
[Authentication](../../../auth/README.md) establishes who is asking.
[Checks](../../checks/README.md) covers saved authority,
[Grants](../../grants/README.md) covers model grants and
[Turns](../../turns/README.md) checks signed turns.

See the [authz guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/authz/main
```

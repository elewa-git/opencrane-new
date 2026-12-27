# Select the permission store

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Permission service settings](../README.md) › Select the permission store

**Reading permission settings**

Supply setting reader → **Validate four values** → Return store binding

A private service needs to know which OpenFGA store and model hold its access rules. The
code here checks the service address, silo name and both OpenFGA identifiers, then returns
them as one set of details. It does not connect to OpenFGA or grant access.

## What it is responsible for

Check the service origin, both OpenFGA identifiers and the silo reference.
Do not connect to the service or grant access.

## Main files

[Permissions](permissions.ts) checks each setting and returns a binding.

## How it connects

Applications supply the setting reader. The [permission client](../../main/src/client.ts)
owns the shape of the result. [Events](../../../events/fields/src/ids.ts)
owns the rules for a silo name.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/authz-settings` at the root.

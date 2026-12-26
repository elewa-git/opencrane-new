# Select the permission store

Read a private service's installation settings.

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

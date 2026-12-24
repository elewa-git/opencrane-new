# Search the app registry

An admin can find the public address of a remote tool server by name.

## What it is responsible for

Show each matching app and send a selected address to the installation
form. The admin must still review and submit the address.

## Main files

[The component](registry-search.component.ts) handles selection and access loss.
[The template](registry-search.component.html) shows names, versions and addresses.

## How it connects

The [search store](../../../../../../state/tools/installation/registry-search.store.ts)
checks results and cancels an older search when the name changes.
[Setup](../setup/README.md) receives the address or a notice that access ended.

## How to run or test it

Run the [search tests](registry-search.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/installation/registry/*.spec.ts'
```

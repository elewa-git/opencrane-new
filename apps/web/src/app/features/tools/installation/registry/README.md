# Search the app registry

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Add an integration](../README.md) › Search the app registry

**Making an app available to assistants**

Type an app's name → **Choose a matching address** → Review and submit the form

An admin often knows an app's name without knowing its server address. This search lists
matching apps with their versions and public addresses, then places the chosen address in
the installation form.

## What it is responsible for

Show each matching app and send a selected address to the installation
form. The admin must still review and submit the address.

## Main files

[The component](registry-search.component.ts) handles selection and access loss.
[The template](registry-search.component.html) shows names, versions and addresses.

## How it connects

The setup page receives the chosen address, or a notice that access has ended.

The [search store](../../../../../../state/tools/installation/registry-search.store.ts)
checks results and cancels an older search when the name changes.
[Setup](../setup/README.md) receives the address or a notice that access ended.

### Business logic

- Choosing a result registers nothing until the admin reviews and submits it.
- Changing the name cancels the older search.

## How to run or test it

Run the [search tests](registry-search.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/installation/registry/*.spec.ts'
```

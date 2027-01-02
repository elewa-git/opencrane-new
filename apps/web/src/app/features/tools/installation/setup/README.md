# Choose an installation source

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Add an integration](../README.md) › Choose an installation source

**Making an app available to assistants**

Decide to add an app → **Choose where it comes from** → Review the tools it offers

An app can be added by entering its remote address, searching for its name or submitting a
hosted package. This page offers those three choices and keeps the selected one visible. It
then shows progress and any tools that still need review.

## What it is responsible for

Keep the chosen source visible and move keyboard focus to the address,
status or access message as the form changes.

## Main files

[The component](mcp-install.component.ts) connects the form to the store.
[The template](mcp-install.component.html) shows source choices, progress
and the tools that still need review.

## How it connects

The installation store sends the request and checks the result, while search and hosted
packages supply their own details.

The [installation store](../../../../../../state/tools/installation/mcp-install.store.ts)
sends the request and checks the result. [Search](../registry/README.md)
offers an address for review. [Hosted packages](../hosted/README.md)
send the selected image for checks.

### Business logic

- An address found through search still needs the admin's review.
- Keyboard focus moves to the address, status or access message as the form changes.

## How to run or test it

Run the [form tests](mcp-install.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/installation/setup/*.spec.ts'
```

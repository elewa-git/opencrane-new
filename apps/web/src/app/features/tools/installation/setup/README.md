# Choose an installation source

An admin can enter a remote address, look up an app or submit a hosted package.

## What it is responsible for

Keep the chosen source visible and move keyboard focus to the address,
status or access message as the form changes.

## Main files

[The component](mcp-install.component.ts) connects the form to the store.
[The template](mcp-install.component.html) shows source choices, progress
and the tools that still need review.

## How it connects

The [installation store](../../../../../../state/tools/installation/mcp-install.store.ts)
sends the request and checks the result. [Search](../registry/README.md)
offers an address for review. [Hosted packages](../hosted/README.md)
send the selected image for checks.

## How to run or test it

Run the [form tests](mcp-install.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/installation/setup/*.spec.ts'
```

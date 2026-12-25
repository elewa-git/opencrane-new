# Personal tools

Keep the member’s available apps and personal restrictions up to date.

## What it is responsible for

A connection identifies an account. Permission to use that account still depends on the
member’s choices and the organisation’s rules.

## Main files

The [app store](my-tools.store.ts) uses [list states](my-tools.types.ts) for searches and
refreshes. The [notice store](personal-connection-notice.store.ts) identifies missing
connections in chat. The [permissions store](tool-permissions.store.ts) records Ask or Block
for a tool.

## How it connects

[My tools](../../../src/app/features/tools/personal/README.md) opens [saved
profiles](connections/README.md), [keys and assistant choices](credentials/README.md) or
[provider sign-in](oauth/README.md) for the selected app.

## How to run or test it

Run the [notice tests](personal-connection-notice.store.spec.ts) with the [tool store
suite](../README.md#how-to-run-or-test-it).

# Personal tool permissions

Let a member require approval or block a tool for their own account.

## What it is responsible for

Explain the organisation’s rules alongside the personal choice. A member can tighten those
rules but cannot grant extra access.

## Main files

The [permission controls](tool-permissions.component.ts) display the saved choices in the
[tool list](tool-permissions.component.html).

## How it connects

The [permission store](../../../../../../state/tools/personal/tool-permissions.store.ts) sends the
member’s change against the last confirmed revision.

## How to run or test it

Run the [permission tests](tool-permissions.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).

# Personal tool permissions

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Personal connections](../README.md) › Personal tool permissions

**Setting limits on your own connected tools**

Read the organisation's rules → **Choose Ask or Block** → Save the personal choice

A member may want an assistant to check with them before it uses a particular tool, or to
leave that tool alone. This screen shows the organisation's rules beside the member's own
choice so both are clear.

## What it is responsible for

Explain the organisation’s rules alongside the personal choice. A member can tighten those
rules but cannot grant extra access.

## Main files

The [permission controls](tool-permissions.component.ts) display the saved choices in the
[tool list](tool-permissions.component.html).

## How it connects

The tool list shows each saved choice, and the permission store sends changes based on the
last confirmed version.

The [permission store](../../../../../../state/tools/personal/tool-permissions.store.ts) sends the
member’s change against the last confirmed revision.

### Business logic

- Members can tighten the organisation's rules for their own account.
- A personal choice can never grant extra access.

## How to run or test it

Run the [permission tests](tool-permissions.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).

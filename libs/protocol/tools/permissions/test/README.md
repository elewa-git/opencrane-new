# Tool permission examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Personal tool settings](../README.md) › Tool permission examples

**Choosing how an assistant may use a tool**

Supply an example choice → **Check its position and identity** → Confirm the setting reads correctly

A member who has never chosen a mode should see that no choice exists. These examples keep
that case separate from a saved Allow, Ask or Block setting. They also try invalid positions
and commands that supply an identity.

## What it is responsible for

Preserve the distinction between a saved mode and the absence of a choice.

## Main files

[Permission tests](tool-permissions.test.ts) reject invalid positions and supplied identities.

## How it connects

The tests run the command and reply checks without a server, and a failure could mean that
settings show a choice the member never made or that a command can name someone else.

The tests run the [command and reply checks](../src/tool-permissions.ts) without a server.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/permissions/test` at the root.

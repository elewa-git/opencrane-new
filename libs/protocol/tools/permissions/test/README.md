# Tool permission examples

Check what a member can submit or read for one tool.

## What it is responsible for

Preserve the distinction between a saved mode and the absence of a choice.

## Main files

[Permission tests](tool-permissions.test.ts) reject invalid positions and supplied identities.

## How it connects

The tests run the [command and reply checks](../src/tool-permissions.ts) without a server.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/permissions/test` at the root.

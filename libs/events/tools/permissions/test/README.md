# Personal choice examples

Keep each saved tool choice tied to its server and member.

## What it is responsible for

Check all pairs of administrator and personal modes, including no recorded choice.

## Main files

[Permission tests](tool-permissions.test.ts) also reject missing identities and command ids in the data.

## How it connects

The tests exercise the [record and mode checks](../src/tool-permissions.ts) in memory.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/tools/permissions/test` at the root.

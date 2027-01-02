# Personal choice examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Personal tool permissions](../README.md) › Personal choice examples

**Choosing how an assistant uses tools**

Save a personal choice → **Try every pair of rules** → Catch a weakened rule

A member who blocks a tool expects that block to hold. These examples try every pairing of
administrator and personal settings, including a member who has made no choice. A failure
could mean that a tool is allowed against someone's rule, or that a choice is saved without
a clear owner.

## What it is responsible for

Check all pairs of administrator and personal modes, including no recorded choice.

## Main files

[Permission tests](tool-permissions.test.ts) also reject missing identities and command ids in the data.

## How it connects

The tests exercise the [record and mode checks](../src/tool-permissions.ts) in memory.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/tools/permissions/test` at the root.

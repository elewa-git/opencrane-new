# Saving a new fact

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Saving a Memory fact](../README.md) › Saving a new fact

**Saving something to memory**

Write a new fact → **Test the input limits** → Refuse invalid input

These tests cover what a member can submit before the service decides who may write. They
try a valid draft, text on both sides of the byte limit, and lists of sources and earlier
revisions. A failure could mean that valid facts would be refused or invalid ones accepted.

## What it is responsible for

Keep the byte limit, reference counts and required fields stable.

## Main files

[save.test.ts](save.test.ts) includes a valid draft, text at both sides of
the byte limit and lists of sources and earlier revisions.

## How it connects

Contributors run them locally without a service or database, while Web separately tests the
feedback shown on a draft.

The [input checks](../src/save.ts) run locally without a service or database.
[Web](../../../../../apps/web/state/memory/save/memory-input.spec.ts) also tests draft feedback.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/save/test` at the root.

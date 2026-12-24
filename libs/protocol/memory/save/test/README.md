# Saving a new fact

Check what a member can submit before the service decides who may write.

## What it is responsible for

Keep the byte limit, reference counts and required fields stable.

## Main files

[save.test.ts](save.test.ts) includes a valid draft, text at both sides of
the byte limit and lists of sources and earlier revisions.

## How it connects

The [input checks](../src/save.ts) run locally without a service or database.
[Web](../../../../../apps/web/state/memory/save/memory-input.spec.ts) also tests draft feedback.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/save/test` at the root.

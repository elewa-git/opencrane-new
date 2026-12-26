# Input for a new fact

Check a draft and then the full command when the member saves it.

## What it is responsible for

Reuse the rules for text, source references and earlier facts.

## Main files

[save.ts](save.ts) combines the command ID, text and fields of a written fact.
[save.types.ts](save.types.ts) describes the request after these checks pass.

## How it connects

The [Web store](../../../../../apps/web/state/memory/memory-panel-store-input.ts)
and [service command](../../../../memory/changes/src/commands.ts) use the same validator.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-memory-save` at the root.

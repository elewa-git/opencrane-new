# Input for a new fact

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Saving a Memory fact](../README.md) › Input for a new fact

**Saving something to memory**

Write a draft → **Check the full request** → Send it for saving

Someone writing a new fact benefits from finding a text problem early. These checks look at
the draft first, then at the full command when the member saves it. They reuse the existing
rules for text, source references and earlier facts.

## What it is responsible for

Reuse the rules for text, source references and earlier facts.

## Main files

[save.ts](save.ts) combines the command ID, text and fields of a written fact.
[save.types.ts](save.types.ts) describes the request after these checks pass.

## How it connects

The Web store and the Memory service use the same check, so both apply the same rules to a
new fact.

The [Web store](../../../../../apps/web/state/memory/memory-panel-store-input.ts)
and [service command](../../../../memory/changes/src/commands.ts) use the same validator.

### Business logic

- The draft text can be checked before the rest of the request is ready.
- The full command combines a command ID with the text and the other fields of a written
  fact.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-memory-save` at the root.

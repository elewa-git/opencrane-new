# Tool definition examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Saved tool definitions](../README.md) › Tool definition examples

**Reviewing a changed tool catalogue**

Supply an example definition → **Check its fields and missing inputs** → Confirm it is accepted or rejected

An input that rejects every value is different from an input with no rule at all. These
examples protect that difference, so a comparison does not confuse the two. They cover both
accepted field formats, additional details, missing inputs and malformed definitions.

## What it is responsible for

Exercise both accepted field formats and reject malformed definitions.

## Main files

[`tool-definition.test.ts`](tool-definition.test.ts) checks named fields,
additional JSON and missing inputs.

## How it connects

The tests pass example definitions straight to the definition check, with no browser or tool
server, and a failure could mean that an admin sees a misleading comparison or that a
malformed definition is accepted.

Vitest calls the [definition check](../src/tool-definition.ts) on example
JSON. The examples need no browser or tool server.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/definitions/test` at the root.

# Tool definition examples

These examples distinguish a rule that rejects every value from an absent rule.

## What it is responsible for

Exercise both accepted field formats and reject malformed definitions.

## Main files

[`tool-definition.test.ts`](tool-definition.test.ts) checks named fields,
additional JSON and missing inputs.

## How it connects

Vitest calls the [definition check](../src/tool-definition.ts) on example
JSON. The examples need no browser or tool server.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/definitions/test` at the root.

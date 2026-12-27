# Model grant examples

Check what the browser may conclude from a grant reply.

## What it is responsible for

Cover both grant operations, incomplete receipts, failure reasons and partial progress.

## Main files

[Receipt examples](model-access.test.ts) keep the expected wire values independent of the checks.

## How it connects

The [grant checks](../src/model-access.ts) run in memory.
The [grant tests](../../../tools/facts/test/integration-facts.test.ts) also check the shared recipient fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/access/test` at the root.

# Register reply examples

Keep the register messages compatible with saved server facts.

## What it is responsible for

Check source kinds, the optional tool count, read times and refusals.

## Main files

[Register tests](integrations.test.ts) supply independent service replies.
[Availability tests](availability.test.ts) check why a current review cannot grant a tool call.

## How it connects

The [validators](../src/integrations.ts) run without a service or database.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/register/test` at the root.

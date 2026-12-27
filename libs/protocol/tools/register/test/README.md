# Register reply examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Integration register](../README.md) › Register reply examples

**Overseeing an organisation's tool servers**

Supply an example service reply → **Check counts, times and refusals** → Confirm the register stays readable

The register must keep working with facts already saved about each server. These examples
check where servers came from, optional tool counts, read times and refusals. They also show
why a current review cannot grant a tool call.

## What it is responsible for

Check source kinds, the optional tool count, read times and refusals.

## Main files

[Register tests](integrations.test.ts) supply independent service replies.
[Availability tests](availability.test.ts) check why a current review cannot grant a tool call.

## How it connects

The tests run the register checks without a service or database, and a failure could mean
that administrators lose sight of saved servers or mistake a review for permission.

The [validators](../src/integrations.ts) run without a service or database.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/register/test` at the root.

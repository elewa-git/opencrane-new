# Memory tool fixtures

Use these examples to run the [Memory gateway tests](../../memory-mcp.test.ts)
against the same set of reviewed tools.

## What it is responsible for

Describe which arguments an assistant sends when reading, saving, correcting
or forgetting a fact. Each test still chooses who has access.

## Main files

[The catalogue](catalogue.ts) lists the four definitions and review instructions.

## How it connects

The [Models helpers](../../../../../libs/models/main/test/support/catalogue-evidence.ts)
calculate the revision of each definition. This folder starts no services.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run apps/server/test/memory-mcp.test.ts`.

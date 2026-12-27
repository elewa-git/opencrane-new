# Memory tool fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Memory tool fixtures

**Checking an assistant's private Memory**

Give a test member some saved facts → **Ask a Memory tool to read or change one** → Compare the reply with the member's rights

An assistant may need to read, save, correct or forget a saved fact. These test definitions
describe what it sends for each action, so tests can check the rights required and how long
a request may wait. A failure could mean that a tool accepts the wrong request, skips a
right or waits too long.

## What it is responsible for

Describe which arguments an assistant sends when reading, saving, correcting
or forgetting a fact. Each test still chooses who has access.

## Main files

[The catalogue](catalogue.ts) lists the four definitions and review instructions.

- [HTTP fixtures](http/README.md) start Server with real access checks and temporary data.

- [Memory timing checks](timing/README.md) measure separate steps without saving fact text or tokens.

- [Memory fact fixtures](facts/README.md) prepare temporary keys, saved history and exact search examples.

- [Memory dispatch checks](dispatch/README.md) save changes between preparation and final permission checks.

- [Memory gateway fixtures](mcp/README.md) prepare and check signed requests for one assistant turn.

- [Memory delivery fixtures](delivery/README.md) connect a Computer to a real gateway and Memory service.

- [Personal plan fixtures](private/README.md) test a subscription that uses a private Memory tool and check when such tools are offered.

## How it connects

Memory tool tests combine these definitions with their own services and choose who has
access in each case.

The [Models helpers](../../../../../tests/fixtures/models-runtime/test/support/catalogue-evidence.ts)
calculate the revision of each definition. Each test starts the services it needs.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/`.

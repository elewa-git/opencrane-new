# Memory tool fixtures

Check how private tools use saved facts, which rights they require and how
long a request can wait for those checks.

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

- [Personal plan fixtures](private/README.md) test a subscription that uses a private Memory tool.

## How it connects

The [Models helpers](../../../../../libs/models/main/test/support/catalogue-evidence.ts)
calculate the revision of each definition. Each test starts the services it needs.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/`.

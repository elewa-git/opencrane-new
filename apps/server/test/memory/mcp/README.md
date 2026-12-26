# Private Memory tool requests

Test what an assistant can read or change through the Model Context Protocol
(MCP) during one live turn.

## What it is responsible for

Keep expected tool names, test credentials and permission examples independent
of the production parser. Use the same values for signed requests and the
checked replies.

## Main files

[Wire examples](examples.ts) name the tool operations, scope choices and
expected events. The [Memory tests](../../memory-mcp.test.ts) use them to
challenge both the gateway and the private backend.

## How it connects

The [shared fixture](../../support/memory/mcp/README.md) starts the actual local
services. [Memory](../../../../../libs/memory/README.md) checks the active turn
and permissions before reading or changing facts.

## How to run or test it

Use the [Server test services](../../README.md). From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-mcp.test.ts
```

# Demo tool tests

These tests check the tools a caller discovers and the reply it receives
when it asks for a synthetic quote.

## What it is responsible for

Exercise the default tool list separately from requests that carry a
credential. A change to one mode should leave the other mode predictable.

## Main files

- [default-catalogue.test.ts](default-catalogue.test.ts) checks the default tool list.
- [server.test.ts](server.test.ts) exercises the tool server.
- [credentials.test.ts](credentials.test.ts) covers credential handling.

## How it connects

The tests call the [demo implementation](../src/README.md). The
[demo package](../README.md) describes the behaviour of the service.
The separate [Odoo tests](../../odoo-mcp/test/README.md) cover business records.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/demo-mcp/test
```

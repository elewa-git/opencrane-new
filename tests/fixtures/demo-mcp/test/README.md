# Demo tool tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Demo MCP test server](../README.md) › Demo tool tests

**Testing how assistants use outside tools**

List the demo tools → **Request a synthetic quote** → Check the reply and access

An assistant can only use a tool properly if the list and the replies are what it expects.
These tests check the demo server both with and without credentials. A failure could mean
that tools have gone missing, a caller is treated wrongly or a change to one mode has
disturbed the other.

## What it is responsible for

Exercise the default tool list separately from requests that carry a
credential. A change to one mode should leave the other mode predictable.

## Main files

- [default-catalogue.test.ts](default-catalogue.test.ts) checks the default tool list.
- [server.test.ts](server.test.ts) exercises the tool server.
- [credentials.test.ts](credentials.test.ts) covers credential handling.
- [Response checks](support/README.md) verify the reply before tests use its fields.

## How it connects

Developers run these tests against the demo server, and the product's catalogue agent
confirms that it can read the same tool list.

The tests call the [demo implementation](../src/README.md). The
[demo package](../README.md) describes the behaviour of the service.
The [catalogue agent](../../../../libs/agents/catalogue/src/discover.ts) checks that the
product can read the demo tool list.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run tests/fixtures/demo-mcp/test
```

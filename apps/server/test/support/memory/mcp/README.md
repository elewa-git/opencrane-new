# Local gateway and private Memory fixtures

Connect an assistant’s Memory tools to a real gateway and a private Server for
one test, with separate credentials and keys.

## What it is responsible for

Start NATS, PostgreSQL and OpenFGA through the Models test fixture. Give the
selected turn exact search results from encrypted facts. Renew its credentials
before each case, without extending the lifetime of a signed request. Close
the gateway and backend before removing their files.

## Main files

- [Service fixture](fixture.ts) installs the hooks, grants and catalogue.
- [Fixture types](fixture.types.ts) describe the headers and encrypted values.
- [Response checks](contracts.ts) validate token times, projected facts and
  the event or reply used to trigger an assertion.
- [Publication](publication.ts) tests changes to the turn or its permissions
  during the last access check and reads the resulting receipt.
- [Request helpers](requests/README.md) sign test calls and prepare the selected facts.

## How it connects

The [Memory tool cases](../../../memory/mcp/README.md) import the fixture before
the handlers they observe. The [local fact helpers](../facts/README.md) keep
each test’s keys inside its temporary directory. Semantic Recall stays off.

## How to run or test it

Start the [Server test services](../../../README.md) and run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-mcp.test.ts
```

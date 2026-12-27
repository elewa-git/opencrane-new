# Local gateway and private Memory fixtures

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Memory tool fixtures](../README.md) › Local gateway and private Memory fixtures

**Checking an assistant's private Memory**

Start a private Server and gateway → **Call a Memory tool during one turn** → Check the reply and its receipt

An assistant reaches Memory through a gateway, so testing the Server alone would miss part
of the journey. This setup connects both for one test, with separate credentials, encrypted
facts and exact search results. A failure could mean that an expired request was accepted,
the wrong fact was returned or a late permission change was missed.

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

Memory tool tests start this setup before the code they examine. They then use its response
checks to inspect token times, returned facts and receipts.

The [Memory tool cases](../../../memory/mcp/README.md) import the fixture before
the handlers they observe. The [local fact helpers](../facts/README.md) keep
each test’s keys inside its temporary directory. Semantic Recall stays off.

### Business logic

- Renewing the test credentials does not extend the life of a signed request.

## How to run or test it

Start the [Server test services](../../../README.md) and run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/
```

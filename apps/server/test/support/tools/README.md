# Tool request fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Tool request fixtures

**Checking who may use a tool**

Sign in a test member → **Control the service replies** → Check the permitted actions

Before members can rely on connected tools, the tests need to show who may use them. These
fixtures provide a signed-in caller and stand-ins for publishing a tool and verifying its
provider. Reviewed, retired and rejected servers are ready as examples, and no live provider
is contacted.

## What it is responsible for

Set up a signed-in tool request and stand in for publication and provider verification
without a live provider.

## Main files

- [Organisation settings](administration/README.md) start isolated services for each case.
- [Catalogue examples](catalogue-examples.ts) cover reviewed, retired and rejected servers.
- [addon-requests.ts](addon-requests.ts)
- [integration-session.ts](integration-session.ts)
- [publication-fixture.ts](publication-fixture.ts)
- [provider-verification-fixture.ts](provider-verification-fixture.ts)

## How it connects

Tool tests send requests as these callers and check which actions are permitted, so a
failure can point to a wrong access decision or a fault in the simulated setup.

[Tool tests](../../tools/README.md) use these callers to check which actions are permitted.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/access
```

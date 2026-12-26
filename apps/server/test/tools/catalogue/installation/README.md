# Tool installation and catalogue monitoring

Check whether a hosted tool can enter review and what happens to its catalogue after publication.

## What it is responsible for

Verify that the installer refuses unsafe credentials before contacting the provider. When the
development stack publishes its test tool, confirm the catalogue stays available if remote
monitoring runs before the next request.

## Main files

- [Hosted registration](hosted-registration.test.ts) checks administrator access and recovers
  the original receipt after an interrupted response.
- [The startup test](startup-mcp.test.ts) checks credential expiry, delivery and the
  refusal saved for a rejected installation.
- [Browser journey fixture](journey-integration-fixture.test.ts) compares the local test tool
  with a remote registration whose provider cannot be reached.

## How it connects

The [development stack](../../../../../../infra/dev-stack/README.md) supplies the worker and
the example catalogue. The tests use saved events to check the [credential
rules](../../../../../../libs/tools/credentials/startup/README.md) and rebuild catalogue rows.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/installation
```

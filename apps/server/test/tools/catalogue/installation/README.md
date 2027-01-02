# Tool installation and catalogue monitoring

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Tool requests](../../README.md) › [Tool catalogue](../README.md) › Tool installation and catalogue monitoring

**Adding a hosted tool to the catalogue**

Register the hosted tool → **Check its credentials** → Monitor the published catalogue

A hosted tool needs safe credentials before its provider is contacted. These tests check
that unsafe credentials are refused, that an interrupted registration recovers its original
receipt and that the development test tool stays listed after monitoring runs. A failure
could expose a provider to an unsafe request or make a published tool disappear.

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

The development stack supplies the worker and example catalogue, and the tests use its saved
events to check credential rules and rebuild the catalogue.

The [development stack](../../../../../../infra/dev-stack/README.md) supplies the worker and
the example catalogue. The tests use saved events to check the [credential
rules](../../../../../../libs/tools/credentials/startup/README.md) and rebuild catalogue rows.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/installation
```

# Model access and configuration

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Model configuration](../README.md) › Model access and configuration

**Setting up models for chat**

Owner reads model settings → **Enable a provider** → Member chooses a model

An owner's provider settings decide which models members can choose. These tests check what
owners can read, how they enable a provider and how the service recovers from a lost reply
or restart. A failure could mean that managed calls begin before money held for earlier
calls is resolved, or that a repeated delivery changes the charge.

## What it is responsible for

Check what owners can read, how they enable providers and what happens during recovery.

## Main files

- [model-access.test.ts](model-access.test.ts)
- [model-access.types.ts](model-access.types.ts)
- [provider-startup.test.ts](provider-startup.test.ts)
- [Switch-on checks](provider-switch-on.test.ts) keep managed calls off until
  earlier holds are resolved. They compare receipts and charges after a lost
  reply, repeated delivery and a restart.
- [provider-visual-contract.test.ts](provider-visual-contract.test.ts)

## How it connects

Provider setup records the owner's choices, and those records determine which providers are
available to members.

[Provider setup](../../../src/providers/README.md) records the choices that determine which
providers are available.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/access
```

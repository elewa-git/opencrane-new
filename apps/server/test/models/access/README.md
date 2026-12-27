# Model access and configuration

Exercise the settings that determine which models a member can choose.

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

[Provider setup](../../../src/providers/README.md) records the choices that determine which
providers are available.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/access
```

# Provider admission

Check which provider handles a turn when an administrator changes the model settings.

## What it is responsible for

An assistant can use its own choice or the installation default. Keep a saved choice for
a turn already in progress. Refuse a new turn when the selected model is paused or the
provider changes during the last spending check.

## Main files

- [Turn admission](provider-turn-admission.test.ts) changes the provider settings during
  a request and checks what the Computer recorded.
- [Routine visibility](provider-routine-presence.test.ts) checks what an administrator
  can learn about existing Routines when a provider or projection is unavailable.

## How it connects

[Provider setup](../../../src/providers/README.md) reads the current choices from NATS.
OpenFGA checks the caller’s access. PostgreSQL supplies the latest Routine position.
Replay must leave both access and provider configuration unchanged.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/admission
```

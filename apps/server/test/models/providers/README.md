# Provider settings

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Model configuration](../README.md) › Provider settings

**Managing model providers**

Administrator reviews settings → **Save a change or pause** → Assistants use the new settings

Administrators choose which models assistants can use, and they can pause new calls before
changing how the service pays for them. These tests check that the administrator still has
permission and that the settings still match what they reviewed. A failure could let an
outdated request overwrite a newer choice, or let someone act after losing their role.

## What it is responsible for

Check that the administrator still has permission and that the saved provider
configuration still matches the one they reviewed. The tests cover stale commands,
lost replies and the period before a permission change reaches the reader.

## Main files

- [Connection checks](verification/README.md) follow the signed request to the local provider.
- [Connection changes](changes/README.md) check key custody and the switch to managed calls.
- [Event inputs](provider.types.ts) describe saved changes and the caller’s session.
- [Wire examples](examples.ts) keep expected event names independent of the implementation.
- [Pausing calls](provider-drain.test.ts) checks when calls can pause and resume.
- [Model choices](provider-bindings.test.ts) follows an administrator’s choice of model.
- [Access checks](provider-binding-guards.test.ts) exercise competing changes and replay.

## How it connects

The tests send signed requests to Server, then check the saved change, the rebuilt settings
and the administrator's current access.

The tests call [Server](../../../src/models/README.md) with signed sessions.
NATS records the change, PostgreSQL rebuilds the settings and OpenFGA checks
which administrator can still make a choice. The provider checks use saved examples.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers
```

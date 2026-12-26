# Provider settings

Check what happens when an administrator changes the models that assistants
can use or pauses new calls before changing how the service pays for them.

## What it is responsible for

Check that the administrator still has permission and that the saved provider
configuration still matches the one they reviewed. The tests cover stale commands,
lost replies and the period before a permission change reaches the reader.

## Main files

- [Event inputs](provider.types.ts) describe saved changes and the caller’s session.
- [Wire examples](examples.ts) keep expected event names independent of the implementation.
- [Pausing calls](../../provider-drain.test.ts) checks when calls can pause and resume.
- [Model choices](../../provider-bindings.test.ts) follows an administrator’s choice of model.
- [Access checks](../../provider-binding-guards.test.ts) exercise competing changes and replay.

## How it connects

The tests call [Server](../../../src/models/README.md) with signed sessions.
NATS records the change, PostgreSQL rebuilds the settings and OpenFGA checks
which administrator can still make a choice. The provider checks use saved examples.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/provider-drain.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/provider-bindings.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/provider-binding-guards.test.ts
```

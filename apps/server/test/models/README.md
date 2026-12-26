# Model configuration

Follow the model settings behind a member’s chat.

## What it is responsible for

Check provider configuration separately from a member’s choice of personal plan and its
limits.

## Main files

- [Provider settings](providers/README.md) check model choices and how calls pause.
- [Private service startup](startup/README.md) checks readiness and restart from saved events.
- [Connection capacity](capacity/README.md) checks which database pool each operation uses.
- [Memory route](models-memory.test.ts) protects the private route across catalogue changes.
- [Provider admission](admission/README.md) checks when a turn may start or resume.
- [Model access and configuration](access/README.md)
- [Personal model plans](plans/README.md)

## How it connects

[Model routes](../../src/models/README.md) expose the settings and status to a signed-in
member.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models
```

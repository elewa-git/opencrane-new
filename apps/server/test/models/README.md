# Model configuration

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Model configuration

**Setting up models for chat**

Administrator sets up a provider → **Check settings behind chat** → Member starts a turn

Before a member can chat, an organisation needs a working model provider, and the member may
also choose a personal plan. These tests check the two separately, along with service
restarts and the database connections that chat depends on. A failure could mean that a turn
starts when it should wait, or that saved settings are lost after a restart.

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

Signed-in members see these settings and their status through the model routes, so the tests
protect the information those routes return.

[Model routes](../../src/models/README.md) expose the settings and status to a signed-in
member.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models
```

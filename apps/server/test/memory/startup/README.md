# Memory startup

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Memory startup

**Starting Server with Memory**

Configure the Memory services → **Complete both required checks** → Allow private Memory to be used

When Memory has been configured, members rely on it being ready after Server starts. Private
Memory must stay off until both required checks pass. These tests examine the running
server, its worker and the packaged turn path. A failure could mean that Memory is missing
after startup or becomes available too early.

## What it is responsible for

Check the running server, its worker and the packaged turn path using the configured Memory
services.

## Main files

- [Admission](memory-admission.test.ts) keeps private Memory off until both journeys pass.
- [memory-main.test.ts](memory-main.test.ts)
- [memory-startup.test.ts](memory-startup.test.ts)
- [memory-worker.test.ts](memory-worker.test.ts)
- [package-memory-turn.test.ts](package-memory-turn.test.ts)

## How it connects

Once Memory is available, its routes check each session and pass requests to the configured
services.

[Memory routes](../../../src/memory/README.md) check the session and pass the request to the
configured Memory services.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/startup
```

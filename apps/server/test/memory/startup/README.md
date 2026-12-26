# Memory startup

Check that Memory is available when a configured Server starts.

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

[Memory routes](../../../src/memory/README.md) check the session and pass the request to the
configured Memory services.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/startup
```

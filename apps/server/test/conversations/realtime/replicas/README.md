# Live updates across replicas

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Live updates](../README.md) › Live updates across replicas

**Following a chat live**

Lose the live connection → **Reconnect through another Server** → Continue from the saved place

A browser that loses its connection may return through a different Server process. These
tests check that updates continue in order from the saved place and that each browser stays
inside its own isolated area, called a silo. A failure could mean missed or repeated
updates, or information crossing between silos.

## What it is responsible for

Check delivery order and isolation when a client resumes a socket on a different Server
process.

## Main files

- [Member readers](realtime-replicas-readers.test.ts) stop even if chat cleanup stalls.
- [Reconnects](realtime-replicas.test.ts) check the saved cursor on a different process.
- [Checks](realtime-replicas-check.ts) compare process identities, updates and close codes.
- [Bad evidence](realtime-replicas-check.test.ts) must fail those checks.
- [Isolation](realtime-replicas-isolation.test.ts) keeps one browser out of another silo.
- [Evidence](support/README.md) records the processes and updates behind these checks.

## How it connects

Two Server processes share the same saved records while the tests interrupt connections,
rebuild the directory and compare what the browser receives.

Two Server processes read the same event store, directory projection and permission
store. Tests can interrupt a connection or rebuild the directory while the browser is
disconnected.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/replicas
```

# Live updates across replicas

Follow a client across Server processes.

## What it is responsible for

Check delivery order and isolation when a client resumes a socket on a different Server
process.

## Main files

- [Member readers](realtime-replicas-readers.test.ts) stop even if chat cleanup stalls.
- [realtime-replicas.test.ts](realtime-replicas.test.ts)
- [realtime-replicas-check.ts](realtime-replicas-check.ts)
- [realtime-replicas-check.test.ts](realtime-replicas-check.test.ts)
- [realtime-replicas-isolation.test.ts](realtime-replicas-isolation.test.ts)

## How it connects

[Socket fixtures](../../../support/sockets/README.md) check incoming messages before a test
makes assertions about them.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/replicas
```

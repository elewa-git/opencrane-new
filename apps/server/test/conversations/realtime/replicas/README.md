# Live updates across replicas

Follow a client across Server processes.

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

Two Server processes read the same event store, directory projection and permission
store. Tests can interrupt a connection or rebuild the directory while the browser is
disconnected.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/replicas
```

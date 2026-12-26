# Live updates

Exercise member and budget notifications on live sockets.

## What it is responsible for

Check the events and validated payloads a signed-in member receives over a socket and when
the server must close it.

## Main files

- [realtime.test.ts](realtime.test.ts)
- [realtime-guards.test.ts](realtime-guards.test.ts)
- [socket-inbox.test.ts](socket-inbox.test.ts)
- [member-budget-live.test.ts](member-budget-live.test.ts)
- [Live updates across replicas](replicas/README.md)

## How it connects

[Socket fixtures](../../support/sockets/README.md) check incoming messages before a test
makes assertions about them.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime
```

# Live updates

Exercise private chat replies, member updates and budget notifications on live sockets.

## What it is responsible for

Check the events and validated payloads a signed-in member receives over a socket and when
the server must close it. Keep private text with the original browser session. Withdraw
the reply if access to its source ends, even when other messages continue to arrive.

## Main files

- [realtime.test.ts](realtime.test.ts)
- [realtime-guards.test.ts](realtime-guards.test.ts)
- [socket-inbox.test.ts](socket-inbox.test.ts)
- [Private replies](private-output.test.ts) check delivery to the original session
  and clearance after a stop, a change to Memory or a lost connection.
- [Private budgets](member-budget-live.test.ts) check each member’s charges
  through the shared socket validator and the close code after removal.
- [Live updates across replicas](replicas/README.md)

## How it connects

[Socket fixtures](../../support/sockets/README.md) check incoming messages before a test
makes assertions about them. The private reply checks connect the local Computer
bridge and exercise the [Server’s delivery code](../../../src/chat/live/README.md).

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime
```

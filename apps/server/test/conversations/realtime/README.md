# Live updates

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Live updates

**Following a chat live**

Open a live connection → **Receive permitted updates** → Lose access and disconnect

People expect replies, member changes and budget notices to appear while they have a chat
open. These tests check what each signed-in member receives and when Server must close the
connection. A failure could mean private text appears in another browser session, or a reply
stays visible after access to its source has ended.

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

The tests connect as signed-in members and validate the messages they receive. The private
reply checks also use a local Computer bridge to exercise Server's delivery code.

[Socket fixtures](../../support/sockets/README.md) check incoming messages before a test
makes assertions about them. The private reply checks connect the local Computer
bridge and exercise the [Server’s delivery code](../../../src/chat/live/README.md).

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime
```

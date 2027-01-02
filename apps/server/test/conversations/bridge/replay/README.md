# Recovering a Computer connection

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Computer bridge lifetime](../README.md) › Recovering a Computer connection

**Recovering an interrupted turn**

Reconnect the Computer → **Send each pending message** → Save reports in order

When a Computer reconnects, the assistant should see each waiting message once and keep the
model chosen for the original turn. These tests lose replies, close conversations and delay
approvals to check that recovery holds. A failure could repeat a message, save reports out
of order, hold up unrelated chats or leave private work behind after shutdown.

## What it is responsible for

Verify that reports are saved in order, even when a reply is lost or a
conversation closes. Keep unrelated conversations moving while one is
waiting for permission. Check that shutdown clears private work.

## Main files

- [Delivery](bridge-replay.test.ts) checks repeated reports, gaps in the
  Computer journal and reconnection after a credential expires.
- [History](history.test.ts) checks that the bridge can find work after a temporary
  failure without repeatedly reading finished conversations.
- [Approvals](approval-wake.test.ts) check that the right Computer wakes after
  a decision and that an outstanding stop request reaches it first.
- [Turn admission](admission.test.ts) checks provider choices, spending limits
  and what happens if the conversation closes during a start or renewal.
- [Shutdown](shutdown.test.ts) checks when the Computer loses its credentials
  and private context if reading saved events takes a long time.

## How it connects

A recovery fixture links Server to a test Computer that records what arrived, so maintainers
can compare it with the saved events.

The [recovery fixture](../../../support/bridge/recovery/README.md) links
[Server](../../../../src/chat/bridge.ts) to a local WebSocket. The
[Computer test channel](../../../../../computer/test/support/bridge/README.md)
can record what the driver received. The tests use NATS to keep the events and
PostgreSQL to check what the bridge can read from the conversation tables.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/replay
```

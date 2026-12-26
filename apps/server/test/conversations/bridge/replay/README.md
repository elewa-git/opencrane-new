# Recovering a Computer connection

Check what Server sends when a Computer reconnects. The assistant should see
each pending message once and keep the model selected for the original turn.

## What it is responsible for

Verify that reports are saved in order, even when a reply is lost or a
conversation closes. Keep unrelated conversations moving while one is
waiting for permission. Check that shutdown clears private work.

## Main files

- [Delivery](../../../bridge-replay.test.ts) checks repeated reports, gaps in the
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

The [recovery fixture](../../../support/bridge/recovery/README.md) links
[Server](../../../../src/chat/bridge.ts) to a local WebSocket. The
[Computer test channel](../../../../../computer/test/support/bridge/README.md)
can record what the driver received. The tests use NATS to keep the events and
PostgreSQL to check what the bridge can read from the conversation tables.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/bridge-replay.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/replay
```

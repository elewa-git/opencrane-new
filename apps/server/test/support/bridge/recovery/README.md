# A Computer that can reconnect

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Computer bridge replay](../README.md) › A Computer that can reconnect

**Testing a Computer connection**

Save a message for each participant → **Close and reopen the connection** → Check which turns were delivered

A dropped connection should leave a conversation ready to continue. This local Computer
starts with saved messages, disconnects and returns to the same chat history. A failure in
the tests that use it could mean that a message was lost, repeated or delivered when it
should have been refused.

## What it is responsible for

Supply the messages, signing key and daily spending limit for one test.
Keep each installation separate and remove its temporary key when the test ends.
The Server bridge decides whether to deliver a turn or refuse it.

## Main files

- [Computer](computer.ts) starts a local WebSocket listener and a test NATS
  server. It can issue signed credentials and record messages across connections.
- [Examples](examples.ts) name the expected requests, interruptions and outcomes.

## How it connects

Bridge recovery tests connect the real Server bridge to this Computer and compare the
messages it recorded with the expected outcomes, including those under a daily spending
limit.

The [bridge recovery tests](../../../conversations/bridge/replay/README.md)
start [Server’s bridge](../../../../src/chat/bridge.ts) with a test event store.
The [socket helpers](../../sockets/README.md) check replies before recording them.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/replay
```

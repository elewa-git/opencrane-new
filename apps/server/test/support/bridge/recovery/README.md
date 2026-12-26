# A Computer that can reconnect

Start a local Computer connection with a saved message for each participant.
Close the socket and reconnect to the same chat history to test recovery.

## What it is responsible for

Supply the messages, signing key and daily spending limit for one test.
Keep each installation separate and remove its temporary key when the test ends.
The Server bridge decides whether to deliver a turn or refuse it.

## Main files

- [Computer](computer.ts) starts a local WebSocket listener and a test NATS
  server. It can issue signed credentials and record messages across connections.
- [Examples](examples.ts) name the expected requests, interruptions and outcomes.

## How it connects

The [bridge recovery tests](../../../conversations/bridge/replay/README.md)
start [Server’s bridge](../../../../src/chat/bridge.ts) with a test event store.
The [socket helpers](../../sockets/README.md) check replies before recording them.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/replay
```

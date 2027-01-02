# Computer bridge lifetime

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Computer bridge lifetime

**Running an assistant's turn**

Open the Computer connection → **Pause or suspend work** → Reconnect and continue

An assistant's work depends on a connection between Server and the right Computer. These
tests open that connection, pause it and bring it back after an interruption. A failure
could mean that work reaches the wrong Computer or cannot continue after a reconnect. Some
checks need a prepared development cluster.

## What it is responsible for

Exercise how the bridge opens, pauses and reconnects to the right Computer. The k3d checks
require a prepared development cluster.

## Main files

- [bridge-k3d.test.ts](bridge-k3d.test.ts)
- [bridge-opening.test.ts](bridge-opening.test.ts)
- [bridge-pausing.test.ts](bridge-pausing.test.ts)
- [bridge-suspend.test.ts](bridge-suspend.test.ts)
- [bridge-retained-call.test.ts](bridge-retained-call.test.ts)
- [Saved session access](access/README.md)
- [Bridge flow control](pressure/README.md)
- [Computer reports](reports/README.md)
- [Recovering a connection](replay/README.md)

## How it connects

Bridge fixtures play the Computer's side of the connection, so maintainers can control when
it replies or disconnects.

[Bridge fixtures](../../support/bridge/README.md) let tests control the Computer side of the
connection.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge
```

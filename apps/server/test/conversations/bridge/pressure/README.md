# Bridge flow control

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Computer bridge lifetime](../README.md) › Bridge flow control

**Running an assistant's turn**

Accept incoming reports → **Hold for slow readers** → Recover after a disconnect

Messages can arrive faster than the other side can read them. These tests slow the reader
down and close the connection after reports have been accepted, then check what is
recovered. A failure could mean that accepted work disappears after a disconnect, or that a
slow reader disrupts the flow of messages.

## What it is responsible for

Check how the bridge handles slow readers and recovers reports that were accepted before a
socket closed.

## Main files

- [bridge-pressure-recovery.test.ts](bridge-pressure-recovery.test.ts)
- [bridge-pressure.test.ts](bridge-pressure.test.ts)
- [bridge-throughput.test.ts](bridge-throughput.test.ts)
- [bridge-channel.test.ts](bridge-channel.test.ts)

## How it connects

Bridge fixtures control the Computer's side, so maintainers can set the pace and choose when
the connection closes.

[Bridge fixtures](../../../support/bridge/README.md) let tests control the Computer side of
the connection.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/pressure
```

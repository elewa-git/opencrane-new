# Bridge flow control

Follow accepted work when messages arrive faster than the receiver can read.

## What it is responsible for

Check how the bridge handles slow readers and recovers reports that were accepted before a
socket closed.

## Main files

- [bridge-pressure-recovery.test.ts](bridge-pressure-recovery.test.ts)
- [bridge-pressure.test.ts](bridge-pressure.test.ts)
- [bridge-throughput.test.ts](bridge-throughput.test.ts)
- [bridge-channel.test.ts](bridge-channel.test.ts)

## How it connects

[Bridge fixtures](../../../support/bridge/README.md) let tests control the Computer side of
the connection.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/pressure
```

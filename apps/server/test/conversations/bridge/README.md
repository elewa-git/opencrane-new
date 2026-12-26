# Computer bridge lifetime

Exercise the connection from Server to a Computer.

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

[Bridge fixtures](../../support/bridge/README.md) let tests control the Computer side of the
connection.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge
```

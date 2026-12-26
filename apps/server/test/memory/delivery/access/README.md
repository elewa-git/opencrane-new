# Changes to permission during a private turn

Check which private replies a Computer may retain when a member or assistant
loses permission to use a fact. A delayed answer from the permission store
does not prove that access has been withdrawn.

## What it is responsible for

Require evidence before stopping a running turn or erasing a completed answer.
Withhold a new credential when the current permission cannot be established.

## Main files

- [Access](access.test.ts) removes membership and grants while private work is
  running or has just finished.
- [Availability](availability.test.ts) separates outages, delayed receipts
  and competing writes from a saved denial.
- [Recall](recall.test.ts) holds back private input and credentials while
  the Computer discovers its tools or renews the turn.

## How it connects

The [running turn](../../../support/memory/delivery/polling/README.md) connects
Server to the Computer over a WebSocket. The tests compare the permission decision
with the messages the Computer can replay. The [polling tests](../polling/README.md)
also check which turn receives the stop.

## How to run or test it

Prepare the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/access
```

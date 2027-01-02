# Memory during a turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Memory during a turn

**Answering with saved facts**

Load facts into a turn → **Track which facts were used** → Stop the turn if a fact is withdrawn

An assistant may be halfway through an answer when the requester withdraws a fact it has
used. Server therefore needs a reliable record of the facts that reached each turn, even
after a lost connection. Should these tests fail, private text could remain available after
withdrawal, or an unrelated conversation could be stopped by mistake.

## What it is responsible for

Keep a record of the fact references that reached the turn. Rebuild that record from
saved events. When a fact changes, stop the affected turn without interrupting a
neighbour or revealing private text.

## Main files

- [Context records](memory-context-record.test.ts) check which references belong
  to a turn and what can be replayed after the conversation closes.
- [Lost replies](memory-bridge-loss.test.ts) check which acknowledgements and
  output reports survive a lost connection.
- [Stopping a turn](memory-stop.test.ts) checks withdrawal during a start,
  renewal, replacement or recovery.
- [Examples](examples.ts) give the tests independent names for saved events and
  expected bridge replies.

## How it connects

Server’s turn handlers use the saved record to send a stop to the right Computer, and the
tests check this with a private event store and a local connection.

The [turn handlers](../../../src/memory/turns/README.md) read conversation events and
send a stop to the matching Computer. The tests use a private event store and a
local Computer connection. The [withdrawal tests](../withdrawal/README.md) follow a
change of access across the wider request.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/context
```

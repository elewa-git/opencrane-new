# Memory during a turn

Check which facts an assistant may use during one turn and what happens to private
output if the worker loses its connection or the requester withdraws a fact.

## What it is responsible for

Keep a record of the fact references that reached the turn. Rebuild that record from
saved events. When a fact changes, stop the affected turn without interrupting a
neighbour or revealing private text.

## Main files

- [Context records](../../memory-context-record.test.ts) check which references belong
  to a turn and what can be replayed after the conversation closes.
- [Lost replies](../../memory-bridge-loss.test.ts) check which acknowledgements and
  output reports survive a lost connection.
- [Stopping a turn](../../memory-stop.test.ts) checks withdrawal during a start,
  renewal, replacement or recovery.
- [Examples](examples.ts) give the tests independent names for saved events and
  expected bridge replies.

## How it connects

The [turn handlers](../../../src/memory/turns/README.md) read conversation events and
send a stop to the matching Computer. The tests use a private event store and a
local Computer connection. The [withdrawal tests](../withdrawal/README.md) follow a
change of access across the wider request.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-context-record.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-bridge-loss.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-stop.test.ts
```

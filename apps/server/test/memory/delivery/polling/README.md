# Withdrawing private output from a Computer

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Memory request fixtures](../../README.md) › [Changes made through Memory tools](../README.md) › Withdrawing private output from a Computer

**Withdrawing facts from a private answer**

Correct or forget a loaded fact → **Tell the Computer to stop** → Confirm the Computer cleared its copy

When someone forgets a fact, an answer that used it may still be held on a Computer. These
tests follow the stop request until the Computer acknowledges that the private output has
gone. If one fails, withdrawn text might still be replayed, or another person’s conversation
on the same Computer might be interrupted.

## What it is responsible for

Check which session receives a stop, when the bridge can retry and which facts
still count after a turn ends. Keep the effect on the Computer distinct from
the record in the event store.

## Main files

- [Delivery](memory-delivery.test.ts) covers renewal, interruptions,
  competing polls, stalled history and replacement Computers.
- [Completion](completion.test.ts) checks a private answer after a turn has
  finished and requires the correct receipt for its removal.
- [Changes to facts](facts.test.ts) cover corrections, forgetting and facts
  that depend on another fact. They also check how far the next poll reads.
- [Expiry](expiry.test.ts) advances the clock to the last instant that a
  reference can still be used.

## How it connects

A test Computer receives instructions through Server’s bridge, and its reports are compared
with the event store and the messages it can still replay.

The [running turn](../../../support/memory/delivery/polling/README.md) uses Server’s
bridge and a test Computer. The tests compare WebSocket reports with NATS events
and inspect which private messages the Computer can still replay.
[Access tests](../access/README.md) cover a different reason to stop the same turn.

<details>
<summary>Technical details</summary>

Follow a private turn from its first loaded fact to a stop or an acknowledgement
that the Computer erased the answer. Another person’s conversation on that
Computer must be able to carry on.

</details>

## How to run or test it

Prepare the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/polling
```

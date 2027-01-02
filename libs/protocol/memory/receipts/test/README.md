# Memory change examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Memory change receipts](../README.md) › Memory change examples

**Changing saved memory**

Receive a change reply → **Test its evidence** → Refuse missing or wrong evidence

These tests use independent examples of the replies Server sends after a memory change. They
cover saves, corrections, removals, conflicts and a busy service. A failure could mean that
the website would confirm a change without enough evidence, accept proof of the wrong
operation or report a completed removal that has no time.

## What it is responsible for

Check whether the reply contains enough evidence to confirm a change.
Reject evidence for the wrong operation.

## Main files

[Receipt tests](memory-changes.test.ts) cover save, correction, removal and
a busy service. A completed removal must have a time.
[Wire examples](receipt-values.test.ts) check unconfirmed results,
conflicts and the two different cleanup outcomes.

## How it connects

Contributors run the examples directly against the receipt checks, without a running service
or member account.

The examples exercise the [validators](../src/receipts.ts) directly.
They do not need a running service or a member account.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/receipts/test` at the root.

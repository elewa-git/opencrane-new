# Memory change examples

Use independent examples of the replies Server sends to Web.

## What it is responsible for

Check whether the reply contains enough evidence to confirm a change.
Reject evidence for the wrong operation.

## Main files

[Receipt tests](memory-changes.test.ts) cover save, correction, removal and
a busy service. A completed removal must have a time.
[Wire examples](receipt-values.test.ts) check unconfirmed results,
conflicts and the two different cleanup outcomes.

## How it connects

The examples exercise the [validators](../src/receipts.ts) directly.
They do not need a running service or a member account.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/receipts/test` at the root.

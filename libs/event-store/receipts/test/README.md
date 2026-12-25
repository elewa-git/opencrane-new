# Receipt examples

Check that callers can still interpret the result of a write.

## What it is responsible for

Pin the names that distinguish a confirmed result from an uncertain one.

## Main files

[Receipt examples](append-receipt.test.ts) check statuses, refusals and recovery.

## How it connects

Compare the [published values](../src/append-receipt.ts) with independent examples.
The [store tests](../../main/test/append-outcomes.test.ts) exercise NATS separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/event-store/receipts/test`.

# Receipt values

Keep both sides of an event write in agreement.

## What it is responsible for

Name confirmed writes, refusals and the evidence a retry can recover.

## Main files

[Append receipt](append-receipt.ts) owns the values for each result.
[Receipt types](append-receipt.types.ts) group the values that can accompany the same evidence.

## How it connects

The [write contract](../../main/src/contract.ts) describes which fields
accompany each value. The adapter owns the actual write.

## How to run or test it

Run `nice -n 10 npx vitest run libs/event-store/receipts/test`.

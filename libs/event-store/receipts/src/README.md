# Receipt values

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [Event write receipts](../README.md) › Receipt values

**Defining the names for write results**

Attempt the write → **Name its result** → Act on the receipt

The code that saves a change and the code that asked for it must understand the result in
the same way. This folder holds the shared names for confirmed writes, refusals and evidence
found during a retry. Results that can carry the same evidence are grouped together.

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

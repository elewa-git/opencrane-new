# Delivery receipts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Files](../../README.md) › [File delivery](../README.md) › Delivery receipts

**Sending files to a Computer**

Save the delivery receipt → **Compare receipt with file** → Decide whether to resend

After a restart, a Computer may already have the file it is about to be sent. These tests
check that saved receipts answer that question correctly, using sample records in
conversation order. A failure could mean a Computer misses a file, receives a needless
second copy, or has malformed delivery data accepted as proof.

## What it is responsible for

Match both identifiers, handle old receipts and refuse malformed delivery data.
Server checks access and controls the transfer.

## Main files

[receipt.test.ts](receipt.test.ts) supplies records in conversation order.

## How it connects

The tests call [the receipt check](../src/receipt.ts) with saved events.
They need no database, socket or live Computer.

## How to run or test it

Run `nice -n 10 npx vitest run libs/files/delivery/test` from the repository root.

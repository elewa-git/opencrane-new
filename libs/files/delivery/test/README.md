# Delivery receipts

Check whether a Computer needs another copy after a restart.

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

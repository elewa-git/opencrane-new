# Compare recovered event history

A broker can save a write even if its caller never sees a receipt.

## What it is responsible for

Check event order, the last position for each subject and the receipts
from before a failure. Report which unresolved events are visible.

## Main files

[The shared checks](failover-check.ts) reject repeated commands, changed
receipts and claims of a successful write after loss of a majority.

## How it connects

The [cluster tests](../../../../libs/event-store/main/test/README.md)
supply the saved records. These checks compare them in memory.

## How to run or test it

Run the [history examples](../test/README.md) with Vitest.

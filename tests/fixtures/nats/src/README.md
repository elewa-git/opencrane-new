# Compare recovered event history

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [NATS cluster checks](../README.md) › Compare recovered event history

**Testing recovery of the event log**

Collect receipts before failure → **Read the recovered history** → Report unresolved events found

An event can be saved even though the sender never hears back. This code compares receipts
with the recovered history and shows which of those uncertain events are visible. A failed
check can reveal a repeated command, a changed receipt or a claimed success after most
servers were lost.

## What it is responsible for

Check event order, the last position for each subject and the receipts
from before a failure. Report which unresolved events are visible.

## Main files

[The shared checks](failover-check.ts) reject repeated commands, changed
receipts and claims of a successful write after loss of a majority.

## How it connects

Cluster tests supply the saved records, and the comparison takes place in memory.

The [cluster tests](../../../../libs/event-store/main/test/README.md)
supply the saved records. These checks compare them in memory.

<details>
<summary>Technical details</summary>

A broker can save a write even if its caller never sees a receipt.

</details>

## How to run or test it

Run the [history examples](../test/README.md) with Vitest.

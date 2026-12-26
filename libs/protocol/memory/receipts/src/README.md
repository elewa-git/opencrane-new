# Memory receipt validators

Check the result of one Memory command before Web changes the panel.

## What it is responsible for

Separate the evidence required to confirm a save, correction or removal.
A hidden fact may still be waiting for cleanup.

## Main files

[Validators](receipts.ts) check each response. [Types](receipts.types.ts)
derive the fields available after the check. [Result values](receipt-values.ts)
keep the checks and Web in agreement about every accepted reply. They also
tell a reader that saving a nightly setting does not start work.

## How it connects

The [Web stores](../../../../../apps/web/state/memory/README.md) match
the checked reply to the member's request. Server decides who may change a fact.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

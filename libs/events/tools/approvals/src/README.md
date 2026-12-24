# Cancellation fields

Check a saved tool approval before showing its reason on a card.

## What it is responsible for

Accept a cancellation with a recognised reason or an older record without one.
Leave the decision to cancel to the caller.

## Main files

[approval-cancellation.ts](approval-cancellation.ts) defines the reason values, their check and the
record that holds it.

## How it connects

The [registry](../../../main/src/registry.ts) checks the record. The
[card contract](../../../../protocol/main/src/approvals.ts) checks the reason.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

# Memory reply validators

A page, a readable fact and a notice of removal each have different required fields.

## What it is responsible for

Check a reply before the browser relies on its contents. Never keep text
or links from an unavailable record.

## Main files

[Named values](read-values.ts) define scope kinds, fact kinds, statuses
and reasons. [Checks](reads.ts) validate the values. [Types](reads.types.ts)
derive the fields a caller can use after validation.

## How it connects

[The Web reader](../../../../../apps/web/state/memory/requests/memory-panel-reads.ts)
passes a validator to its request helper and handles refused reads.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

# Saved event examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Permission and tool dispatch records](../README.md) › Saved event examples

**Guarding decision record compatibility**

Update decision event modules → **Compare exports against saved examples** → Keep historical logs readable

These tests compare exported decision names against saved examples so a changed name is
caught even when readers and writers adopt the new spelling together. Separate checks verify
historical call identifiers, control characters, routes and outcomes. A failure means
existing silos could no longer read old permission and dispatch records.

## What it is responsible for

Detect a changed name even when a reader and writer agree on the new spelling.

## Main files

- [Decision names](decision-event.test.ts) compares exported names with saved examples.
- [Call IDs](decision-call-id.test.ts) checks old records, control characters, routes and outcomes.

## How it connects

The examples use [the event names](../src/decision-event.ts) without a database or event log.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

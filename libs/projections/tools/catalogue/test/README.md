# Register labels

An older record can still be visible after the tool server changes.

## What it is responsible for

Pin the labels and details returned for a saved address, version or refusal.

## Main files

[Label examples](details.test.ts) check which details a viewer can see and
how the register describes an older refusal or an unfamiliar stage.

## How it connects

These tests call the [source](../src/source.ts) and [status](../src/status.ts)
helpers directly. [Replay tests](../../../main/test/mcp-evidence.test.ts)
also check how current policy affects the displayed result.

## How to run or test it

Use the [catalogue checks](../README.md#how-to-run-or-test-it).

# Register labels

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Tool projections](../../README.md) › [Tool catalogue rows](../README.md) › Register labels

**Reviewing your organisation's tools**

Take a saved server record → **Prepare its labels** → Compare them with the expected result

An older record can stay visible in the register after a tool server changes. These examples
check the labels shown for a saved address, version or refusal, including unfamiliar stages.
A failure could mean that an administrator sees a misleading status or a detail that should
have stayed private.

## What it is responsible for

Pin the labels and details returned for a saved address, version or refusal.

## Main files

[Label examples](details.test.ts) check which details a viewer can see and
how the register describes an older refusal or an unfamiliar stage.

## How it connects

Maintainers run these examples directly against the label code, while separate replay tests
check how current policy affects the displayed result.

These tests call the [source](../src/source.ts) and [status](../src/status.ts)
helpers directly. [Replay tests](../../register/test/mcp-evidence.test.ts)
also check how current policy affects the displayed result.

## How to run or test it

Use the [catalogue checks](../README.md#how-to-run-or-test-it).

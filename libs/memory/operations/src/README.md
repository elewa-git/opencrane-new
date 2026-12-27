# Safe refusal reasons and timings

The [Memory operation logs](../README.md) explain failures and slow steps.

## What it is responsible for

Measure existing operations. Keep private errors, input and credentials out of log entries.

## Main files

- [operations.ts](operations.ts) recognises safe reasons and measures requests.
- [operations.types.ts](operations.types.ts) lists refusal codes.
  It uses the [Memory context refusal](../../../events/main/src/memory-server-id.ts) sent to callers.
- [measurements.types.ts](measurements.types.ts) defines the stages and outcomes in these logs.
- [memory-timing.ts](memory-timing.ts) measures the checks before a model or tool call.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) and [Models](../../../models/main/README.md)
use the [structured logger](../../../observability/README.md) through this package.

## How to run or test it

Run the [package checks](../README.robot.md#tests) from the repository root.

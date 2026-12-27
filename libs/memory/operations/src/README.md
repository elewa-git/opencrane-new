# Safe refusal reasons and timings

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory operation logs](../README.md) › Safe refusal reasons and timings

**Investigating Memory problems**

Start a Memory operation → **Measure it and classify failures** → Read the safe log entry

A slow or refused request is hard to investigate without a record of what happened. This
code times existing Memory operations and picks out refusal reasons that are safe to report.
Private errors, input and credentials stay out of the entries.

## What it is responsible for

Measure existing operations. Keep private errors, input and credentials out of log entries.

## Main files

- [operations.ts](operations.ts) recognises safe reasons and measures requests.
- [operations.types.ts](operations.types.ts) lists refusal codes.
  It uses the [Memory context refusal](../../../events/memory/recall/src/memory-server-id.ts) sent to callers.
- [measurements.types.ts](measurements.types.ts) defines the stages and outcomes in these logs.
- [memory-timing.ts](memory-timing.ts) measures the checks before a model or tool call.

## How it connects

Server and Models wrap their checks with these helpers and send the results to the
structured logger.

[Server](../../../../apps/server/src/memory/README.md) and [Models](../../../models/main/README.md)
use the [structured logger](../../../observability/README.md) through this package.

### Business logic

- Refusal codes, stages and outcomes come from fixed lists, so private error text is not
  copied into an entry.
- Checks before a model or tool call are measured too, which helps an operator find the slow
  step.

<details>
<summary>Technical details</summary>

The [Memory operation logs](../README.md) explain failures and slow steps.

</details>

## How to run or test it

Run the [package checks](../README.robot.md#tests) from the repository root.

# Tool call checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool call records](../README.md) › Tool call checks

**Running a tool for an assistant**

Assistant requests a tool → **Check identifiers and evidence** → Save the outcome

A tool call must keep the same identity from the first request to the saved result. This
source folder checks that identifier and the evidence gathered along the way. Readers can
then connect an outcome with the call that caused it.

## What it is responsible for

Validate identifiers and the saved evidence of a dispatch. The caller checks
access and decides whether another attempt is safe.

## Main files

- [Call text](tool-call.ts) checks an identifier without loading the dispatch schemas.
- [Dispatch](tool-dispatch.ts) checks admission, the start, outcome and adapter references.

## How it connects

The [Computer](../../../../../apps/computer/src/reports/item-reports.ts) and
[request parser](../../../../protocol/tools/requests/src/call.ts) both check the call ID.
The [registry](../../../main/src/registry.ts) checks the saved dispatch result.

### Business logic

- The same text rules apply to a call ID from the first request to the saved outcome.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

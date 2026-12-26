# Tool call checks

Share one spelling check from the first request to the saved outcome.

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

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

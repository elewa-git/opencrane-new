# Cleanup and scheduled checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Tool credential maintenance](../README.md) › Cleanup and scheduled checks

Start with reconciliation, because it holds the ownership and history checks that decide
whether a private copy can be removed.

## Main files

- [connection-cleanup.ts](connection-cleanup.ts) — Clean up superseded copies after a saved
  account change
- [connection-reconciliation.ts](connection-reconciliation.ts) — Decide whether each private
  copy must be kept or removed
- [connection-scan.ts](connection-scan.ts) — Run the serial scan and stop safely between pages

[Verification](../README.robot.md#verification)

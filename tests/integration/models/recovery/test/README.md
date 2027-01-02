# Recovery scenarios

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model budget recovery checks](../README.md) › Recovery scenarios

These tests address the risk of losing, repeating or misapplying a budget change after a
failure.

## Main files

- [budget-recovery.test.ts](budget-recovery.test.ts) — Rebuild budget state after uncertain
  writes, failed reads and queue delays
- [hold-leadership.test.ts](hold-leadership.test.ts) — Refuse stale leaders and permits queued
  beyond expiry
- [hold-recovery.test.ts](hold-recovery.test.ts) — Recover interrupted model calls and provider
  checks without reviving released holds
- [loss-backfill.test.ts](loss-backfill.test.ts) — Match older loss reports to the correct hold
  and record any uncertainty

[Verification](../README.robot.md#verification)

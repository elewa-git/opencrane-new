# Accounting and charge list tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Charge review and resolution](../README.md) › Accounting and charge list tests

These tests address the risk of miscounted charges, missing usage shown as zero and slow reads
over long histories.

## Main files

- [accounting.test.ts](accounting.test.ts) — Check charge totals, ownership filters and replay
  against budget history
- [effects-read.test.ts](effects-read.test.ts) — Check fast charge lists and separate missing
  usage from confirmed zero charges

[Verification](../README.robot.md#verification)

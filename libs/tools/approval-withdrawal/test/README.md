# Approval withdrawal tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Withdrawing outdated tool approvals](../README.md) › Approval withdrawal tests

These tests address the risk of keeping stale consent or cancelling an approval because of an
unrelated change.

## Main files

- [approval-cancellation.test.ts](approval-cancellation.test.ts) — Check grant revocations,
  installation boundaries and tool policy reasons
- [approval-turn.test.ts](approval-turn.test.ts) — Check which conversation changes end a turn
  or make its approval stale

[Verification](../README.robot.md#verification)

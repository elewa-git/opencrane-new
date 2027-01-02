# Package boundary tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tools](../../README.md) › [Hosted tool registration](../README.md) › Package boundary tests

These tests address the risk that server code reaches the hosted admission writer or raw tool
writer through a public import.

## Main files

- [hosted-admission-boundary.test.ts](hosted-admission-boundary.test.ts) — Check that callers
  can load only specific public tool operations

[Verification](../README.robot.md#verification)

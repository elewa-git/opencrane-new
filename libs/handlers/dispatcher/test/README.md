# Upgrade session checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Event dispatcher](../README.md) › Upgrade session checks

Another database client could write data during an upgrade, so these tests check which sessions
are allowed and which are refused.

## Main files

- [upgrade-sessions.test.ts](upgrade-sessions.test.ts) — Check that maintenance sessions are
  allowed and unknown or client sessions are refused

[Verification](../README.robot.md#verification)

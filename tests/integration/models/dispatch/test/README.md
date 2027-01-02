# Dispatch scenarios

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model dispatch checks](../README.md) › Dispatch scenarios

These tests address the risk of spending against a decision that is no longer valid.

## Main files

- [dispatch.test.ts](dispatch.test.ts) — Check budget limits, operation order, duplicate keys
  and expired holds around the final gate
- [root-append-retry.test.ts](root-append-retry.test.ts) — Recheck access and the deadline when
  saving a root is retried
- [root-dispatch.test.ts](root-dispatch.test.ts) — Follow a turn's root budget through grant,
  dispatch, Stop and late settlement

[Verification](../README.robot.md#verification)

# Outbound rule checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Outbound access rules](../README.md) › Outbound rule checks

These tests address the risk of accepting an unsafe destination, losing a revocation or
trusting a saved rule with the wrong identity.

## Main files

- [egress-policy.test.ts](egress-policy.test.ts) — Check destination names, revocation replay
  and saved rule identity

[Verification](../README.robot.md#verification)

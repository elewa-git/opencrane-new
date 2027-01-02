# Managed startup boundaries

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Managed model call startup tests](../README.md) › Managed startup boundaries

Slow history or mixed connection state can undermine a call before its first send. Failed relay
receipt recovery can lose the evidence of how a connection ended.

## Main files

- [fixture-database-boundary.test.ts](fixture-database-boundary.test.ts) — Check that fixture
  database handles and worker positions remain separate
- [managed-decision.test.ts](managed-decision.test.ts) — Exercise managed admission, connection
  isolation, history limits and settlement
- [managed-gateway.test.ts](managed-gateway.test.ts) — Check gateway key use, route refusal and
  the order of startup preparation
- [egress-startup.test.ts](egress-startup.test.ts) — Check receipt recovery, cancellation and
  timer clean-up across startup and shutdown

[Verification](../README.robot.md#verification)

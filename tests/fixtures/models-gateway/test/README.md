# Gateway fixture helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Models Gateway Test Fixtures](../README.md) › Gateway fixture helpers

Cross-run port collisions and stale PostgreSQL session locks can cause misleading startup and
delivery test results.

## Main files

- [gateway-delivery-fixture.ts](gateway-delivery-fixture.ts) — Coordinate exclusive PostgreSQL
  test locks and local delivery fixture state
- [test-gateway.ts](test-gateway.ts) — Spawn the reviewed Gateway binary on temporary ports and
  confirm its bind message

[Verification](../README.robot.md#verification)

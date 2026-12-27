# Decision history integration tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model decision history tests](../README.md) › Decision history integration tests

Outdated or excessive history reads could delay a decision or reserve money on the wrong
evidence.

## Main files

- [decision-activity.test.ts](decision-activity.test.ts) — Check event order, captured
  positions, retained rows and reads across long histories
- [decision-cost.test.ts](decision-cost.test.ts) — Compare read costs and examine refusals,
  timeouts and budget holds
- [session-configuration-claims.test.ts](session-configuration-claims.test.ts) — Refuse signed
  claims that conflict with the saved sharing class
- [summary-memory.ts](summary-memory.ts) — Measure memory retained by summary caches using
  synthetic events

[Verification](../README.robot.md#verification)

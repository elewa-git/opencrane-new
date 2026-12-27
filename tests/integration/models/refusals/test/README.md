# Refusal scenarios

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model refusal checks](../README.md) › Refusal scenarios

These tests address the risk of weakening a refusal or leaking its private cause when something
else fails.

## Main files

- [decision-error.test.ts](decision-error.test.ts) — Compare public replies with private
  reasons for failed reads
- [decision-precedence.test.ts](decision-precedence.test.ts) — Keep access refusals ahead of
  outages and audit failures
- [decision-refusal.test.ts](decision-refusal.test.ts) — Separate unavailable dependencies from
  refusals and check resumed turns after restart
- [model-access-refusal.test.ts](model-access-refusal.test.ts) — Carry a removed model grant
  through as a refusal before any spend

[Verification](../README.robot.md#verification)

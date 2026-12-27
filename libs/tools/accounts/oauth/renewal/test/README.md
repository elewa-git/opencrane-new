# Renewal safety tests

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [Personal OAuth renewal](../README.md) › Renewal safety tests

These tests guard against duplicate provider requests, replayed or copied claims, altered
account bindings and admin-blocked accounts joining a saved renewal.

## Main files

- [refresh.test.ts](refresh.test.ts) — Exercise claim, exchange, save and recovery flows and
  pin expected public replies and event values
- [steps.ts](steps.ts) — Arrange a confirmed OAuth test account and drive individual renewal
  steps as its token comes due

[Verification](../README.robot.md#verification)

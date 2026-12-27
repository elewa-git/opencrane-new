# Budget actor tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Budget decisions](../README.md) › Budget actor tests

These tests address overspending, double counting and stops recorded against the wrong task.

## Main files

- [root-budget.test.ts](root-budget.test.ts) — Checks allowances, concurrent calls, restarts
  and unchanged retries
- [root-stop-evidence.test.ts](root-stop-evidence.test.ts) — Checks that stops need matching
  evidence and leave other root tasks usable

[Verification](../README.robot.md#verification)

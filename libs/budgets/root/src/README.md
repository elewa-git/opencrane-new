# Allowance and refusal source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Run allowances and refusals](../README.md) › Allowance and refusal source

Start with [root-allowance.procedure.ts](root-allowance.procedure.ts) because it defines how a run is identified, limited and
stopped.

## Main files

- [budget-refusal.ts](budget-refusal.ts) — Record the first refusal for a turn and explain it
  to the caller
- [root-allowance.procedure.ts](root-allowance.procedure.ts) — Set a run's spending limit and refuse more work once
  it is used up
- [root-budget.ts](root-budget.ts) — Check each call against its run before it starts or is sent
- [models](models/README.md) — Describe a run and a repeated call

[Verification](../README.robot.md#verification)

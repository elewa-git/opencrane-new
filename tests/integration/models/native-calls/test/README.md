# Native call tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Native model call checks](../README.md) › Native call tests

Stale access or a miscounted child call could let delegated work continue after permission is
withdrawn or the shared allowance is spent.

## Main files

- [native-budget.test.ts](native-budget.test.ts) — Check shared budgets, replayed costs and
  refusals before dispatch
- [native-call-access.test.ts](native-call-access.test.ts) — Check revoked models, team payers
  and shared access at both child depths
- [native-call-check.test.ts](native-call-check.test.ts) — Check saved delegation chains,
  claims, computer identity and model scope

[Verification](../README.robot.md#verification)

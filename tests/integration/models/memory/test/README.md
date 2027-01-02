# Memory integration tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Memory access and policy tests](../README.md) › Memory integration tests

Loose claim, deadline or upgrade checks could admit an unsuitable request or overwrite an
administrator's decision.

## Main files

- [initial-memory-timing.test.ts](initial-memory-timing.test.ts) — Check initial read timing
  and preservation of earlier write or caller deadlines
- [memory-context.test.ts](memory-context.test.ts) — Vary signatures, claims and lifetimes to
  examine signed context validation
- [memory-policy.test.ts](memory-policy.test.ts) — Exercise catalogue expiry, resumed
  installation, lookalike refusal and policy upgrades
- [memory-rights.test.ts](memory-rights.test.ts) — Check saved grants and revocations, including
  the risk that a cached Remember policy outlives its original catalogue expiry

[Verification](../README.robot.md#verification)

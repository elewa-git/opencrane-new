# Runtime fixture helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Models Runtime Test Fixtures](../README.md) › Runtime fixture helpers

State leakage, inaccurate zero-charge settlement waits and concurrent background delivery can
destabilise Models runtime and provider tests.

## Main files

- [Catalogue evidence helpers for model runtime tests](support/README.md)
- [fixture.ts](fixture.ts) — Build isolated Models histories, approval harnesses and budget
  settlement waiters
- [managed-fixture.ts](managed-fixture.ts) — Configure managed provider harnesses and halt
  background delivery before adding foreign history
- [native-allowance.ts](native-allowance.ts) — Seed native call allowances for saved-record
  admission and access tests

[Verification](../README.robot.md#verification)

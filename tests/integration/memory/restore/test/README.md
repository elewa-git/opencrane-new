# Memory restore tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Memory integration tests](../../README.md) › [Memory restore checks](../README.md) › Memory restore tests

These tests cover the risk that recovery from an older backup revives forgotten facts or
proceeds with the wrong key or incomplete history.

## Main files

- [memory-restore.test.ts](memory-restore.test.ts) — Three tests covering repeated replay of
  older events, refusal of a matching wrong key and refusal of truncated current source
  history.
- [guard.mjs](guard.mjs) — Test-only guard that intercepts and counts forbidden effects and
  injects changed custody or source evidence

[Verification](../README.robot.md#verification)

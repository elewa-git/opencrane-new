# Turn check source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Turn identity and origin checks](../README.md) › Turn check source

Start with the binding check for signed turn details, then read the origin check for turns that
need a recorded claim.

## Main files

- [turn-binding-check.ts](turn-binding-check.ts) — Matches signed details, delegation and
  computer to the recorded turn
- [turn-origin.ts](turn-origin.ts) — Checks the recorded claim and detects stopped or replaced
  runs

[Verification](../README.robot.md#verification)

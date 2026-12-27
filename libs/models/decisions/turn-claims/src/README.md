# Token and allocation checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Turn token and allowance checks](../README.md) › Token and allocation checks

Start with the token and route checks, because the other decision packages rely on the claims
they return.

## Main files

- [decision-context.types.ts](decision-context.types.ts) — Describe the computer, turn and
  sequence verified together
- [decision-turn-token.ts](decision-turn-token.ts) — Match requests to routes and validate
  signed turn claims
- [turn-allocation.ts](turn-allocation.ts) — Match the active turn to its original budget
  allocation

[Verification](../README.robot.md#verification)

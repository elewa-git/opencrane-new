# Computer state and credential tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Computer access and control](../README.md) › Computer state and credential tests

These tests address the risk that long histories, replaced Computers or a recent suspension
leave access checks with incorrect state.

## Main files

- [computer-summary-memory.test.ts](computer-summary-memory.test.ts) — Check that retained
  state stays bounded over long histories
- [computer-summary.test.ts](computer-summary.test.ts) — Compare incremental summaries with
  full rebuilds and check control state
- [credentials.test.ts](credentials.test.ts) — Check credential reuse and refusal after
  suspension

[Verification](../README.robot.md#verification)

# Rebuild safety tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projection table rebuilds](../README.md) › Rebuild safety tests

These tests check that a failed or mismatched rebuild leaves the live member list alone. They
also check that existing readers keep their access after a replacement.

## Main files

- [rebuild.test.ts](rebuild.test.ts) — Failed, mismatched and interrupted rebuild checks

[Verification](../README.robot.md#verification)

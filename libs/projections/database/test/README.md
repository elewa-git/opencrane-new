# Database harness and lock tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projection database adapters](../README.md) › Database harness and lock tests

The first file gives other tests a temporary database. The second checks that taking a free
lock does not set the same time limit twice.

## Main files

- [database.ts](database.ts) — Temporary test databases
- [lock-acquisition.test.ts](lock-acquisition.test.ts) — Free lock time limit check

[Verification](../README.robot.md#verification)

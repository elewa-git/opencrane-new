# Search, erasure and restore tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Memory projections](../../README.md) › [Searchable memory facts](../README.md) › Search, erasure and restore tests

These tests address the risk that forgotten text returns or valid facts are lost after a
restart, replay or restore.

## Main files

- [memory-restore.test.ts](memory-restore.test.ts) — Check restore refusals and repeated replay
  of older events
- [memory.test.ts](memory.test.ts) — Check search, permanent erasure and identical rebuilds
- [preparation.test.ts](preparation.test.ts) — Check that failure logs omit text and key bytes

[Verification](../README.robot.md#verification)

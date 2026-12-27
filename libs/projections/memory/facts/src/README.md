# Fact projection source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Memory projections](../../README.md) › [Searchable memory facts](../README.md) › Fact projection source

Start with the main projection to see how events become searchable facts, then check the
smaller rule for competing revisions.

## Main files

- [memory-revision.ts](memory-revision.ts) — Decide whether an incoming revision replaces the
  current one
- [memory.ts](memory.ts) — Build searchable facts, revision links and erasure records

[Verification](../README.robot.md#verification)

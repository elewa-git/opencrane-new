# Fact projection source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Memory projections](../../README.md) › [Searchable memory facts](../README.md) › Fact projection source

Start with `memory.ts` to see how events become searchable facts. Then read how facts are saved and
how competing revisions are settled.

## Main files

- [models](models/README.md) — Describes a saved memory
- [memory.ts](memory.ts) — Checks each Memory event and passes it to the right update
- [memory-writes.infra.ts](memory-writes.infra.ts) — Saves facts, their links and the change history
- [maintenance-records.infra.ts](maintenance-records.infra.ts) — Saves nightly maintenance runs and reviews
- [memory-search.logic.ts](memory-search.logic.ts) — Splits text into the words that a search can match
- [memory-revision.ts](memory-revision.ts) — Decides whether an incoming revision replaces the
  current one
- [memory-tables.infra.ts](memory-tables.infra.ts) — Creates and removes the tables

[Verification](../README.robot.md#verification)

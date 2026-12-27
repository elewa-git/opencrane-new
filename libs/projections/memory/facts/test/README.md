# Search, erasure and replay tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Memory projections](../../README.md) › [Searchable memory facts](../README.md) › Search, erasure and replay tests

These local tests address the risk that forgotten text returns or valid facts are lost during
search, erasure or replay. Recovery checks for older events are covered in the
[memory restore integration suite](../../../../../tests/integration/memory/restore/README.md).

## Main files

- [memory.test.ts](memory.test.ts) — Check search, permanent erasure and identical rebuilds
- [preparation.test.ts](preparation.test.ts) — Check that failure logs omit text and key bytes

[Verification](../README.robot.md#verification)

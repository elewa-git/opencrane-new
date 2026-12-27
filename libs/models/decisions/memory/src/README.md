# Memory access source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Memory access checks](../README.md) › Memory access source

Start with the context check, because it selects whose notes a turn may use and which grants
apply.

## Main files

- [loaded-memory.ts](loaded-memory.ts) — Recheck facts already loaded into a conversation
- [memory-context.ts](memory-context.ts) — Check turn, ownership and grants for Memory use
- [memory-preparation.ts](memory-preparation.ts) — Collect history and receipts before the
  final check
- [memory-prepare-request.ts](memory-prepare-request.ts) — Prepare signed requests for one Memory
  operation in a specific generation and turn
- [memory-prepare-request.types.ts](memory-prepare-request.types.ts) — Describe the claims and
  services used before private notes are loaded

[Verification](../README.robot.md#verification)

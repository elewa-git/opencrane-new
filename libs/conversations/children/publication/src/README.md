# Publication workflow and parent origin lookup

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Side conversations](../../README.md) › [Side conversation answer publication](../README.md) › Publication workflow and parent origin lookup

Start with the publication workflow to follow how conversation histories load, review receipts
get signed and answers publish.

## Main files

- [origin.ts](origin.ts) — Resolve a visible parent link while rejecting mismatched silos or
  hidden records
- [publication.types.ts](publication.types.ts) — Define shared shapes for review bindings,
  loaded histories, attempts and failures
- [publication.validators.ts](publication.validators.ts) — Validate review and publish inputs,
  answer length, source turns and restricted starts
- [publications.ts](publications.ts) — Load both histories, issue signed ten-minute review
  receipts and publish verified answers

[Verification](../README.robot.md#verification)

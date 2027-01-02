# Tool register source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Tool projections](../../README.md) › [Tool register and publication status](../README.md) › Tool register source

Start with the catalogue projection for server availability, then follow publication status to
see how reviews match receipts.

## Main files

- [models](models/README.md) — Names the tables behind the register
- [mcp-catalogue.ts](mcp-catalogue.ts) — Saves each server's policy and stage as events are replayed
- [register-entries.logic.ts](register-entries.logic.ts) — Turns saved rows into the entries administrators see
- [publication-status.ts](publication-status.ts) — Records publication history and looks up its
  result

[Verification](../README.robot.md#verification)

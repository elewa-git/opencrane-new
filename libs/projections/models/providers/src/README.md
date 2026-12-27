# Provider projection source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Model read projections](../../README.md) › [Model provider projection](../README.md) › Provider projection source

Start with `provider-state.ts` to see which facts a provider change alters and when an older
result is set aside. Then read how those facts are saved and rebuilt.

## Main files

- [provider-state.types.ts](provider-state.types.ts) — Names every fact kept about one provider
- [provider-state.ts](provider-state.ts) — Works out the new facts from one provider event
- [providers.ts](providers.ts) — Saves the facts in tables and reads them for administrators
- [provider-rebuild.ts](provider-rebuild.ts) — Recreates both tables from the event log when they
  are lost or suspected to be wrong, then swaps the new rows in at once

[Verification](../README.robot.md#verification)

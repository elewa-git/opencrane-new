# Catalogue source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool catalogue](../../README.md) › [Tool registration and catalogue checks](../README.md) › Catalogue source

Start with registration to follow setup in Server, then read the monitor to see the checks used
by the gateway.

## Main files

- [mcp-catalogue-watch.ts](mcp-catalogue-watch.ts) — Check configured services and record
  catalogue changes
- [registration.ts](registration.ts) — Save remote registrations and read their latest outcome
- [models](models/README.md) — Describes a reported tool list and the watch settings
- [watch-state.logic.ts](watch-state.logic.ts) — Decide when a server is open for calls and when to check
  it again
- [captured-catalogue.logic.ts](captured-catalogue.logic.ts) — Compare a new tool list with the reviewed
  one

[Verification](../README.robot.md#verification)

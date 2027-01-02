# Event writing source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [Event writing](../README.md) › Event writing source

Start with the checked write to follow conflict handling, then read the event builder to see
which metadata it supplies.

## Main files

- [append-checked-state.ts](append-checked-state.ts) — Retry conflicting writes after a fresh
  access check
- [server-event.ts](server-event.ts) — Build Server events with complete metadata

[Verification](../README.robot.md#verification)

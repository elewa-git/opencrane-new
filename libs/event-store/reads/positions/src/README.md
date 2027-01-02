# Single event source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [Event history reads](../../README.md) › [Single event reads](../README.md) › Single event source

Start with the first-event reader because it holds the creation checks and the reuse of saved
positions.

## Main files

- [read-event-at.ts](read-event-at.ts) — Read one event at a known position
- [read-first-event.ts](read-first-event.ts) — Find and recheck a creation event

[Verification](../README.robot.md#verification)

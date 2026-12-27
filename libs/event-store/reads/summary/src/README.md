# History summary source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [Event history reads](../../README.md) › [History summaries](../README.md) › History summary source

Start with the summary reader because it controls how events are checked, added and cached.

## Main files

- [snapshot-positions.ts](snapshot-positions.ts) — Check several subjects at one log position
- [stream-summary.ts](stream-summary.ts) — Build, reuse and inspect cached summaries

[Verification](../README.robot.md#verification)

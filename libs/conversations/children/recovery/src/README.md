# Turn admission holds and request recovery

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Side conversations](../../README.md) › [Side conversation hold and recovery](../README.md) › Turn admission holds and request recovery

Start with the turn hold checks to see what keeps a first turn waiting, then read request
recovery to see how stalled starts catch up.

## Main files

- [child-hold.ts](child-hold.ts) — Gate first-turn admission for side conversations until
  matching activation and the private gateway are available
- [recover-child-requests.ts](recover-child-requests.ts) — Verify queued requests against saved
  events and finish incomplete side conversation stages in bounded passes

[Verification](../README.robot.md#verification)

# Selection and access checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Choosing a tool account](../README.md) › Selection and access checks

Start with the main selection logic, because it brings membership, grants and account evidence
into one decision.

## Main files

- [connection-positions.ts](connection-positions.ts) — Choose which authority changes cancel a
  pending key check
- [connection-selection.ts](connection-selection.ts) — Check access and read or change the
  selected account
- [connection-selection.types.ts](connection-selection.types.ts) — Define the evidence and
  results used by selection checks
- [saved-tool-grants.ts](saved-tool-grants.ts) — Work out from saved events whether a member
  was granted a server
- [saved-selection.ts](saved-selection.ts) — Compare a requested choice with what was already
  saved
- [selection-status.ts](selection-status.ts) — Describe an account to the member and to a turn
- [selection-refusals.ts](selection-refusals.ts) — Tell callers why a choice was not read or
  saved

[Verification](../README.robot.md#verification)

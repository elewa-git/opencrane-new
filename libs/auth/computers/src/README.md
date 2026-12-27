# Computer state and credentials

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Computer access and control](../README.md) › Computer state and credentials

Start with the summary, because it combines the Computer, turn and control records used in
access checks.

## Main files

- [models](models/README.md) — Describe what is remembered about a Computer
- [computer-summary.ts](computer-summary.ts) — Rebuild Computer, turn and takeover state from
  saved events
- [control-phase.ts](control-phase.ts) — Name the stages of a takeover
- [takeover-history.ts](takeover-history.ts) — Accept a takeover record only when it follows the
  earlier ones
- [turn-history.ts](turn-history.ts) — Record when turns start and close
- [credentials.ts](credentials.ts) — Issue and check credentials against the current Computer
  grant

[Verification](../README.robot.md#verification)

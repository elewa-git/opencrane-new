# Turn input and reports

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Preparing assistant turns](../README.md) › Turn input and reports

Start with the input selection code because it decides which message and files a turn receives.

## Main files

- [bridge-input.ts](bridge-input.ts) — Select pending messages and uploads, then prepare the
  turn request
- [bridge-input.types.ts](bridge-input.types.ts) — Define the saved chat, upload and assistant
  session data
- [bridge-report-kind.ts](bridge-report-kind.ts) — Identify routine starts and turns that await
  an isolated process exit

[Verification](../README.robot.md#verification)

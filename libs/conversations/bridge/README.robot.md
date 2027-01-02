# Preparing assistant turns

[Preparing assistant turns](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-bridge/input` | [src/bridge-input.ts](src/bridge-input.ts) |
| `@opencrane/conversations-bridge/input/types` | [src/bridge-input.types.ts](src/bridge-input.types.ts) |
| `@opencrane/conversations-bridge/report-kind` | [src/bridge-report-kind.ts](src/bridge-report-kind.ts) |

## Contract

- `pendingMessage` and `pendingUploads` select work, and `startTurnFrame` asks the Computer to
  start one turn from a saved message.
- Only a receipt from the selected Computer can clear an upload from that Computer's queue.
- `needsPrivateExit` uses the saved session, and `isRoutineStartReport` uses the saved sender
  attempt.
- Callers must supply the saved chat and participation order used for delivery and history
  checks.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/bridge
```

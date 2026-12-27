# Evidence for stopping spending

[Evidence for stopping spending](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/budgets-stop-evidence` | [src/root-stop-evidence.ts](src/root-stop-evidence.ts) |
| `@opencrane/budgets-stop-evidence/routine-approval` | [src/routine-approval-evidence.ts](src/routine-approval-evidence.ts) |
| `@opencrane/budgets-stop-evidence/models/root-stop` | [src/models/root-stop.model.ts](src/models/root-stop.model.ts) |

## Contract

- `readRootStopEvidence` loads the saved reason within the caller's deadline and withholds
  private event details on failure.
- `readRoutineApproval` reads terminal approval evidence without expiring the card or opening
  its encrypted review. Expiry must be handled elsewhere.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/budgets/stop-evidence
```

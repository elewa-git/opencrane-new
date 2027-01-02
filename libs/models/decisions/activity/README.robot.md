# Current turn and access checks

[Current turn and access checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-activity` | [src/decision-activity.ts](src/decision-activity.ts) |
| `@opencrane/models-decisions-activity/activity-changes` | [src/activity-changes.logic.ts](src/activity-changes.logic.ts) |
| `@opencrane/models-decisions-activity/queued-message` | [src/queued-message.logic.ts](src/queued-message.logic.ts) |
| `@opencrane/models-decisions-activity/models/turn-activity` | [src/models/turn-activity.model.ts](src/models/turn-activity.model.ts) |

## Contract

- `decisionActivity` loads turn history first, then checks for changes made during the
  decision.
- Managed or scheduled history must load before the short access deadline starts. An identifier
  from another turn is never coerced into a match.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/activity
```

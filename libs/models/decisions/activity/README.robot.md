# Current turn and access checks

[Current turn and access checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-activity` | [src/decision-activity.ts](src/decision-activity.ts) |

## Contract

- `decisionActivity` loads turn history first, then checks for changes made during the
  decision.
- Managed or scheduled history must load before the short access deadline starts. An identifier
  from another turn is never coerced into a match.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/activity
```

# Personal settings projection

[Personal settings projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-people-settings` | [src/personal-settings.ts](src/personal-settings.ts) |
| `@opencrane/projections-people-settings/survey-progress` | [src/survey-progress.logic.ts](src/survey-progress.logic.ts) |

## Contract

- `personalSettings` replays checked onboarding events into encrypted four-step survey progress
  that can be restored from the event log.
- `readSurvey` and `surveyCanBeSkipped` expose a member's current survey state and whether the
  survey can be skipped.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/people/settings
nice -n 10 npx vitest run libs/projections/people/settings/test
```

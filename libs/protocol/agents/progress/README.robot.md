# Saved progress checks

Use `progressSchema` from `@opencrane/protocol-agents-progress` for the survey
reply to `GET /api/onboarding`. Use `surveySummarySchema` for the survey part
of a [persona](../persona/README.robot.md) or [welcome](../welcome/README.robot.md)
reply. Both checks run in memory. Neither reads a session nor authorises a change.

## Full reply

[The validator](src/progress.ts) accepts the two survey and review states
and the four [welcome states](../onboarding/src/entry.ts). `OnboardingState`
names all six. The [Progress type](src/progress.types.ts) from
`@opencrane/protocol-agents-progress/types` includes the state,
optional allowed actions and survey details.

The generation must be positive and the position non-negative. A numeric
next step must be from one to four. A null next step means all answers
are saved. Saved steps start at one and must be consecutive. Keep the ISO
time and only the [validated answer fields](../survey/README.robot.md).
When an answer fails its own check, retain only the step number so the
survey can offer a fresh draft. A missing or invalid step number fails the read.

## Survey summary

Keep the same generation, position and order checks. Return only the step
number in each answer. Discard private text, choices, times and the next step.

## Verification

[Progress tests](test/progress.test.ts) check the saved states, damaged answers,
step order and omission of private answers from summaries.
[Screen tests](../../../../apps/web/src/app/features/agents/welcome/survey/test/survey.component.spec.ts)
exercise restoring answers and recovering an uncertain save.

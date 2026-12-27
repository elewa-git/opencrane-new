# Onboarding entry and progress

Use the [progress check](src/progress.ts) to read the reply from
`GET /api/onboarding`. It checks the step number and validates answers with
[Survey](../survey/README.robot.md). Persona and welcome need only the step numbers.

## HTTP paths

Import `OnboardingRoute` from `@opencrane/protocol-agents-onboarding/routes`.
Use the `Revision` and `Receipt` patterns when registering routes. In Web, use
`personaRevisionPath` and `onboardingReceiptPath` with the original identifier.
Each helper encodes the identifier as a single path segment. Send no private text
or credentials in the URL.

## Entry

Import `onboardingEntrySchema` directly from
`@opencrane/protocol-agents-onboarding/entry`. The [account response](../../people/members/src/members.ts)
can name a pending survey or persona review from the same list of steps.

`onboardingEntrySchema` checks the `next` field in `GET /api/onboarding/entry`.
`SetupPage` lists the accepted values. Only `survey`, `persona`, `welcome`
and `workspace` are valid. The browser
maps those names to local addresses. It handles 204, 401 and 403 before
looking for a destination. A 403 just after a confirmed invitation can be
temporary, so the browser waits for membership in that case. [Entry tests](test/onboarding-entry.test.ts)
check all four names and reject arbitrary addresses.

## Progress and commands

`progressSchema` checks the GET reply. `OnboardingState` names the two
survey and review states alongside the four states of the welcome chat. The `Progress` type from
`@opencrane/protocol-agents-onboarding/types` includes the state,
optional allowed actions and survey details. The generation must be positive
and the position non-negative. A numeric next step must be from one to four.
A null next step means all answers are saved. Saved steps start at one and
must be consecutive. Keep the ISO time and only the validated answer fields.
When an answer fails its own check, retain only the step number so the
survey can offer a fresh draft. A missing or invalid step number fails the read.

`SurveyAction` distinguishes `skip` from `save_step` with an answer.
The [survey types](../survey/src/survey.types.ts) come from the validators.
`SurveyCommand` adds the command ID, generation and expected position.
`PersonaCommand` covers revision, approval and restart. [Welcome](../welcome/README.robot.md) checks starts, answers and archive choices.

[Persona review](../persona/README.robot.md) checks revision IDs, stale details
and receipts for a revision, approval or restart.

## Verification

[Progress tests](test/survey.test.ts) check the saved state and damaged answers.
[Survey tests](../survey/test/survey.test.ts) cover the four step numbers,
unrecognised choices, missing fields and extra fields. [Screen tests](../../../../apps/web/src/app/features/agents/welcome/survey/test/survey.component.spec.ts)
exercise restoring answers and recovering an uncertain save.

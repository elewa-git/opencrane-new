# Welcome contracts

Use the [progress check](src/progress.ts) to read the reply from
`GET /api/onboarding`. It checks the step number and validates answers with
[Survey](../survey/README.robot.md). Persona and welcome need only the step numbers.

## Entry

Import `onboardingEntrySchema` directly from
`@opencrane/protocol-agents-onboarding/progress`. The [account response](../../main/src/members.ts)
can name a pending survey or persona review from the same list of steps.

`onboardingEntrySchema` checks the `next` field in `GET /api/onboarding/entry`.
Only `survey`, `persona`, `welcome` and `workspace` are valid. The browser
maps those names to local addresses. It handles 204, 401 and 403 before
looking for a destination. A 403 just after a confirmed invitation can be
temporary, so the browser waits for membership in that case. [Entry tests](../../main/test/onboarding-entry.test.ts)
check all four names and reject arbitrary addresses.

## Progress and commands

`progressSchema` checks the GET reply. Its `Progress` type includes the state,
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

## Persona review

`personaProgressSchema` checks `GET /api/onboarding` for review. It requires
a positive survey generation, a non-negative position, the steps array and
a nullable current revision. It does not read individual answers or require a
next step. Approval can be absent or null. A saved approval includes the
revision number, ID and ISO time.

`welcomeAvailabilitySchema` reads only the welcome status and optional
`assistantAssigned`. `personaRevisionListSchema` and `personaDetailSchema`
accept revision IDs of 1 to 200 ASCII letters, digits, underscores or hyphens.
`matchesCurrentRevision` checks the selected ID, revision number, current flag
and survey generation before Web offers approval.

`personaApprovalReceiptSchema`, `personaRevisionReceiptSchema` and
`surveyRestartReceiptSchema` require a confirmed status, command ID and
matching operation. Only approval requires the server time. Web compares the
command ID with the one it sent before accepting any receipt.

## Verification

[Persona tests](../../main/test/persona.test.ts) cover revision IDs, stale
details and operation-specific receipts.

[Contract tests](test/survey.test.ts) cover the four step numbers,
unrecognised choices, missing fields and extra fields. [Screen tests](../../../../apps/web/src/app/features/agents/welcome/survey/test/survey.component.spec.ts)
exercise restoring answers and recovering an uncertain save.

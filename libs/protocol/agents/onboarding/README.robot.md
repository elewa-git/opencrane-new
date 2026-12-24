# Welcome contracts

The [public entry point](src/index.ts) exports each Zod schema and its
inferred type from [survey.ts](src/survey.ts), [progress.ts](src/progress.ts),
[persona.ts](src/persona.ts) and [welcome.ts](src/welcome.ts). The [main package](../../main/src/index.ts)
re-exports the same objects from `@opencrane/protocol-agents-onboarding`.
The browser checks each `survey.steps[].answers` value in the response to
`GET /api/onboarding` through `@opencrane/protocol`.

## Command identifiers

Use `chatIdSchema` from `@opencrane/events-conversations/ids` for the identifiers
in the survey and welcome commands. [The identifier check](../../../events/conversations/main/src/ids.ts)
also applies to welcome replies.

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
The [command types](src/commands.types.ts) come from the validators.
`SurveyCommand` adds the command ID, generation and expected position.
`PersonaCommand` covers revision, approval and restart. `WelcomeCommand`
distinguishes starting a welcome from answering the saved question.
These types describe what [Web](../../../../apps/web/state/onboarding/README.md)
sends. The [command validator](src/survey-commands.ts) also accepts
`restart`, `revise` and `approve`. It rejects extra fields. It checks each
new answer with the same rules as [Events](../../../events/main/src/survey.ts).
Personal onboarding checks the current generation and position, the member’s
access to each group and which revision can be approved.

## Identity and save results

The [Protocol session check](../../identity/sessions/README.robot.md)
`sessionIdentitySchema` reads `authenticated` and a nullable `user` from
`GET /auth/me`. A user may have no name. The form treats that as an empty
suggestion. A signed-out reply clears private drafts.

`surveyReceiptSchema` reads a string `status` from the POST or the subsequent
status GET. Only `confirmed` lets the store move on. For a 503 response
`unknownSurveyStatusSchema` recognises `status: unknown`. The store checks the
original command ID when the outcome is uncertain.

## Accepted fields

| Step | Export and type | Fields in addition to the literal `step` |
| --- | --- | --- |
| 1 | `savedName`, `NameAnswers` | `preferredName` is a string. `pronouns` is a string or `null`. |
| 2 | `savedWork`, `WorkAnswers` | `workDescription` is a string. `groupIds` is an array of strings. |
| 3 | `savedStyle`, `StyleAnswers` | `tone` is `direct`, `warm` or `formal`. `length` is `brief` or `detailed`. `citations` is a boolean. |
| 4 | `savedTasks`, `TaskAnswers` | `tasks` is an array of `draft_documents`, `compare_supplier_proposals` or `summarise_meetings`. `ownTask` is a string or `null`. |

Every listed key is required. Parsing strips additional keys. The
[Web form](../../../../apps/web/src/app/features/agents/welcome/README.robot.md)
owns draft limits and messages. The [server route](../../../../apps/server/src/onboarding/routes.ts)
uses `surveyAnswersSchema` from Events when reading the saved answer.
These checks never authorise a write or confirm a save.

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

## Welcome chat

The [command checks](src/welcome-commands.ts) reject extra fields.
`welcomeCommandSchema` requires a command ID, positive generation, expected
position and script version. A start selects a variant and can include the
approved revision. An answer identifies the welcome and its first question.
[Personal onboarding](../../../agents/personal/onboarding/README.robot.md#welcome-commands)
checks that the revision, question and answer match the member’s history.
`welcomeArchiveCommandSchema` requires both IDs, a boolean archive choice
and the last archive position the member saw.

`savedWelcomeSchema` reads `GET /api/onboarding/welcome`. Before start it
checks the assignment and whether the survey or persona is required.
After start it checks the question, answer, variant, position and times for
`welcome-v1`. The survey generation can be absent.

`welcomeProgressSchema` reads the survey generation, position and list of
steps using the same check as review. Both summaries keep only the step
numbers and require them in order. This reply requires an approval field.
It accepts null or a revision number and ID, without requiring the approval
time. It does not need the current revision or individual answers.

`welcomeReceiptSchema` recognises `confirmed` and `completion_pending` for
starting a welcome or recording an answer. Web checks the command ID and
operation. `WelcomeArchiveCommand` carries the welcome ID, command ID,
archive choice and expected archive position. `welcomeArchiveReceiptSchema`
requires a confirmed archive operation and a positive position.

## Verification

[Welcome tests](../../main/test/welcome.test.ts) check the saved question,
missing generation, approval and distinct archive confirmation.

[Persona tests](../../main/test/persona.test.ts) cover revision IDs, stale
details and operation-specific receipts.

[Contract tests](../../main/test/survey.test.ts) cover the four step numbers,
unrecognised choices, missing fields and extra fields. [Screen tests](../../../../apps/web/src/app/features/agents/welcome/survey/test/survey.component.spec.ts)
exercise restoring answers and recovering an uncertain save.

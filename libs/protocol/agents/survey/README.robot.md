# Welcome survey fields

Import saved answers and the two status checks from `@opencrane/protocol-agents-survey`.
The [answer and command types](src/survey.types.ts) are available from
`@opencrane/protocol-agents-survey/types`. `SurveyAction` picks an answer or a skip.
`SurveyCommand` adds a command ID, generation and position. `PersonaCommand`
covers revision, approval and restart. Load the stricter
[command check](src/survey-commands.ts) from
`@opencrane/protocol-agents-survey/commands`.

Read the five operations, step numbers, tones, lengths, tasks, revision modes
and `SurveySaveStatus` from
`@opencrane/protocol-agents-survey/choices`. [These values](src/choices.ts) can
be used by a form without loading the validators.

## Changing the survey or persona

Require a command ID, a positive survey generation and a non-negative expected
position. Reject extra fields. Use `chatIdSchema` from
`@opencrane/events-conversations/ids` for command and revision IDs.

The browser reads the [saved survey choices](../../../events/agents/onboarding/src/survey-choices.ts)
for steps, tone, length, task and revision mode. The same validators check commands and replies.

| Operation | Additional fields |
| --- | --- |
| `save_step` | `answers` must pass `surveyAnswersSchema` from `@opencrane/events-agents-onboarding`. |
| `skip`, `restart` | No additional fields. |
| `revise` | `mode` is `generate` or `replace`. `replacement` is an optional string. |
| `approve` | A positive `revision` and a `revisionId`. |

[Personal onboarding](../../../agents/personal/onboarding/README.robot.md)
checks the current generation, position, member access and revision.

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
owns draft limits and messages. [Personal onboarding](../../../agents/personal/onboarding/main/src/history.ts)
uses `surveyAnswersSchema` from Events when reading the saved answer.
These checks never authorise a write or confirm a save.

[Wire examples](test/survey.test.ts) cover each answer, all five operations,
invalid choices, missing fields and the two save results.

# Saved answer contracts

The [public entry point](src/index.ts) exports each Zod schema and its
inferred type from [survey.ts](src/survey.ts). The [main package](../../main/src/index.ts)
re-exports the same objects from `@opencrane/protocol-agents-onboarding`.
The browser checks each `survey.steps[].answers` value in the response to
`GET /api/onboarding` through `@opencrane/protocol`.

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

## Verification

[Contract tests](../../main/test/survey.test.ts) cover the four step numbers,
unrecognised choices, missing fields and extra fields. [Screen tests](../../../../apps/web/src/app/features/agents/welcome/survey.component.spec.ts)
exercise restoring answers and recovering an uncertain save.

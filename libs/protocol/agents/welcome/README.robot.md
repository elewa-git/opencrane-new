# Welcome replies and commands

Use `@opencrane/protocol-agents-welcome` for [saved replies](src/welcome.ts)
and archive requests. Use `@opencrane/protocol-agents-welcome/commands` for
the start and answer checks. `SavedWelcome` and the [command types](src/commands.types.ts)
are available from `@opencrane/protocol-agents-welcome/types`.

Read `WelcomeEvent` and `WelcomeVariant` from `@opencrane/protocol-agents-welcome/choices`.
The [event names](../../../events/agents/onboarding/src/onboarding.ts) identify the saved
start, answer or archive change that confirms a request.
[Progress](../progress/README.robot.md) checks the survey summary.
[Onboarding](../onboarding/src/entry.ts) names the saved welcome states and
[Survey](../survey/src/choices.ts) names a confirmed save and the number of steps to complete.

## Personal chat

Import `WelcomeRefusal` and its type `WelcomeRefusalReason` from `@opencrane/protocol-agents-welcome/types`.
A `welcome_required` response means the member must complete welcome before a
personal message or turn can be saved.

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
`welcome-v1`. The survey generation can be absent. Read the script and
variant with the checks for a start. The next question uses the step ID
check for an answer, with `null` allowed after the last question.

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

[Welcome tests](test/welcome.test.ts) cover the saved question, missing generation,
approval and distinct archive confirmation. The
[read check](../../../../scripts/whole-stream-contracts.mjs) verifies that
Personal onboarding imports the same start and answer checks through the
direct public module.

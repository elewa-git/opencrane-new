# Welcome questions and personal chat

Use the [onboarding write](../main/README.robot.md#conditional-write) after checking
the original command. Compare the saved fields before returning a receipt.

## Questions and receipts

Server validates the start, answer and archive requests with their Protocol schemas.
Read `SetupPage` and `WelcomeStatus` from Protocol when choosing the next page.
Use `surveyStepCount` from the survey contract before offering review or welcome.
Reject an answer over 4,096 UTF-8 bytes before encryption.

Choose the question by saved script version and variant. For `welcome-v1` an assigned
assistant uses `weekly_help`. Without one, use `continue_to_workspace`.
`welcomeCommand` writes an answer only after checking the assignment and original
receipt. `welcomeArchiveCommand` checks the completed welcome and previous archive position.

## Chat access

Use the refusal from `@opencrane/protocol-agents-welcome/types` so that the chat
validator recognises the same reason as the server guard.

`requirePersonalWelcome` runs before a personal message or turn start. A missing
completion raises `WelcomeRequired`. The [ordering cases](../../../../../apps/server/test/identity/welcome/welcome-ordering.test.ts)
check that a refusal happens before any use of a Computer or Memory.

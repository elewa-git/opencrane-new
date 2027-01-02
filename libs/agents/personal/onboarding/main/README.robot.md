# Saved onboarding progress

## History and privacy

`surveyHistory` reads the summary of `personal-${memberId}` with a ten-second deadline.
It copies the saved steps, command references and revisions for each caller.
The result records positions. Use `personaEvent` to load a referenced revision and
check the member before decrypting it. Use the keys for the stream's silo.

## Conditional write

Use `SurveySaveStatus.Confirmed` for the receipt. Web checks the same status when
resuming an interrupted save. Limit history and receipt reads to ten seconds each.

Pass the original deadline and checked history position to `appendOnboarding`.
A rejected or conflicting append cannot be confirmed. After a successful append,
the handler reads back the command and verifies that its position matches the reply.
The caller supplies the operation-specific check. It must recheck membership before
comparing any saved text, even when the event store reports a duplicate.
The caller receives the same receipt for a matching retry. A failure to confirm
the result keeps the checked cause for diagnostics. The log validator preserves
Error instances and replaces unsupported thrown values with a safe marker.

## Command failures

Import `SurveyConflict` and `SurveyUnknown` from
`@opencrane/agents-personal-onboarding/refusals`. Server checks the same classes
for survey, persona, welcome and archive commands. A conflict calls for fresh
progress. An uncertain reply calls for a receipt check using the same command id.

## Retry

`savedCommand` finds an earlier command in that member's history. The command handler
still has to compare the fields of the request and recheck access before returning
the old receipt. Read the [retry rules](../README.robot.md) before changing this path.

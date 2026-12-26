# Saved onboarding progress

## History and privacy

`surveyHistory` reads the summary of `personal-${memberId}` with a ten-second deadline.
It copies the saved steps, command references and revisions for each caller.
The result records positions. Use `personaEvent` to load a referenced revision and
check the member before decrypting it. Use the keys for the stream's silo.

## Command failures

Import `SurveyConflict` and `SurveyUnknown` from
`@opencrane/agents-personal-onboarding/refusals`. Server checks the same classes
for survey, persona, welcome and archive commands. A conflict calls for fresh
progress. An uncertain reply calls for a receipt check using the same command id.

## Retry

`savedCommand` finds an earlier command in that member's history. The command handler
still has to compare the fields of the request and recheck access before returning
the old receipt. Read the [retry rules](../README.robot.md) before changing this path.

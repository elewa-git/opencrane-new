# Survey changes and approvals

Use the [onboarding write](../main/README.robot.md#conditional-write) after checking
the original command. Compare the saved fields before returning a receipt.

## Command contract

Server checks the 16,384-byte limit and the route before calling `surveyCommand`.
Send survey changes on the survey route and revisions and approvals on the persona route.
The [request schema](../../../../protocol/agents/survey/README.robot.md) checks the fields.

## Conflicts and retries

Compare the generation and revision with saved progress. A repeated command may
return its original receipt after the member's current access and the original fields
have been checked. A restart keeps the encrypted history and the last approved revision.
See the [HTTP cases](../../../../../apps/server/test/survey/survey-http.test.ts).

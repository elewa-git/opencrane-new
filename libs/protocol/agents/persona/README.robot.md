# Persona review fields

Use `@opencrane/protocol-agents-persona` to check the [revision and approval replies](src/persona.ts).
Use `@opencrane/protocol-agents-persona/types` for `PersonaProgress` and `PersonaDetail`.
The [survey commands](../survey/README.robot.md#changing-the-survey-or-persona)
specify the accepted changes.

## Persona review

`personaProgressSchema` checks `GET /api/onboarding` for review. It requires
a positive survey generation, a non-negative position, the steps array and
a nullable current revision. It does not read individual answers or require a
next step. Approval can be absent or null. A saved approval includes the
revision number, ID and ISO time.

`welcomeAvailabilitySchema` reads only the welcome status and optional
`assistantAssigned`. `personaRevisionListSchema` and `personaDetailSchema`
accept revision IDs of 1 to 200 ASCII letters, digits, underscores or hyphens.
`matchesCurrentRevision` from `@opencrane/protocol-agents-persona/review` checks the selected ID, revision number, current flag
and survey generation before Web offers approval.

`personaApprovalReceiptSchema`, `personaRevisionReceiptSchema` and
`surveyRestartReceiptSchema` require a confirmed status, command ID and
matching operation. Only approval requires the server time. Web compares the
command ID with the one it sent before accepting any receipt.

## Verification

[Public examples](test/persona.test.ts) cover stale details, revision IDs,
operation-specific receipts and missing approval times.

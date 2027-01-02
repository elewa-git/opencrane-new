# Tool access contract

See [Tool access](README.md) for the publishing and editing workflows.
Import the [validators](src/tool-access.ts) from `@opencrane/protocol-tools-access`.
Import [list and reference types](src/tool-access.types.ts) from `@opencrane/protocol-tools-access/types`.

## Audience checks

`initialReviewAudienceSchema` requires current content and permission results.
The editor and saved facts use [receipt progress](../../record/receipts/src/progress.ts).
Read `toolGrantMembershipSchema` from `@opencrane/protocol-tools-access/membership`
for [saved facts](../facts/src/integration-facts.ts) and publication review.
Each grant includes a current permission result and a membership state of
`joined`, `invited`, `departed`, `unknown` or null. There is no page limit.
The [confirmation store](../../../../apps/web/state/tools/publication/initial-review-confirmation.store.ts)
also requires a complete list and a matching server ID.

`toolAudienceSchema` accepts up to 100 grants while permission changes
are applying. It shares recipient fields with [model grants](../../models/access/README.robot.md).
A membership state here may be a string not recognised by the first review.

## Command recovery

`toolAudienceReferenceSchema` permits only the command ID and action.
`toolAudienceChangeSchema` checks the server ID on the receipt in place of a
model ID. `toolAudienceStatusSchema` keeps the outcome and drops extra fields.

## Explanations

`toolExplanationNamePattern` accepts 1 to 100 ASCII letters, digits,
underscores, full stops or hyphens. The [reply](../../people/inventory/src/member-inventory.ts)
can omit private details after a missing grant. The [tests](test/tool-access.test.ts)
cover the name limits, saved commands and both audience rules.

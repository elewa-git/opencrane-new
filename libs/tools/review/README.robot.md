# Tool review contracts

## Policy

Import `readToolPolicy` and `toolPolicyFromRows` from `@opencrane/tools-review/choices`.
Use the second form with the ordered records already loaded for the server.
Import the commands and receipt lookup from `@opencrane/tools-review/policy`.
Before calling a command, parse the request body with `toolReviewCommandSchema`,
`toolModeCommandSchema` or `toolPublicationCommandSchema` from the same module.
Take the server ID from the route and the administrator ID from the session.
`reviewToolPolicy`, `setToolPolicy` and `publishToolPolicy` record a review,
a mode or a request to publish. `readToolModeChange` returns the saved receipt
after a fresh administrator check. It reports [availability](../../protocol/tools/register/README.robot.md)
separately from access for an individual assistant.
The [event contracts](../../events/tools/catalogue/README.md) define the recorded choices.

## Conditional writes

The [policy commands](src/tool-policy.ts), [registration](../hosted/registration/src/hosted-registration.ts)
and [scan request](../hosted/admission/src/hosted-request.ts) are the only allowed
callers of `saveToolCommand`. The two catalogue callers import it from
`@opencrane/tools-review/hosted-tool-command`. Supply a [checked change](src/hosted-tool-command.types.ts)
with the original command ID, expected sequence and loaded history. Keep the event
type visible at the call site for the [writer check](../../../scripts/check-event-writers.mjs).

Load the server history before the two-second access check. Require current administrator
permission and an owner or administrator membership. Confirm an exact retry against
the saved event. For a new change, check access again before the conditional append
to `mcp-${serverId}`. The earlier of the access deadline and the review expiry applies.

## Gateway publication

Import `publicationEntry` and `publicationDigest` from `@opencrane/tools-review/publication`.
A candidate must have a current review and support personal accounts or no account.
Every unblocked tool needs a review and a price of zero cents. A missing declaration
makes the candidate unavailable. Preparing a replacement does not remove the hold
on calls while Gateway applies it.

## Verification

The [review tests](../../../apps/server/test/tools/integrations/administration/tool-review.test.ts)
cover stale choices and changed definitions. The [publication tests](../../../apps/server/test/tools/integrations/administration/publication.test.ts)
cover concurrent changes. Run the [dependency cases](../../../scripts/dependency-graph.test.mjs)
to verify the three permitted writers and the refusal of neighbouring callers.

# OAuth settings and renewal

## Operator settings

Import `oauthConfigurationSchema` and `oauthConfigurationDigest` from
`@opencrane/tools-credentials-oauth/configuration`. The
[settings validator](src/oauth-configuration.ts) requires a server, connection,
endpoint digest, positive policy revision, issuer, consent endpoint, redirect URI,
client ID and protocol and tool scopes. Reject extra properties. Include the
optional public verification key and endpoints in the digest when configured.
Use the [connection fields](../../../events/connections/main/src/identifiers.ts)
for the lower-case digest and scope lists. The
[tool name format](../../../protocol/tools/requests/README.robot.md#tool-names)
checks the spelling of the scope map's keys. Dispatch still rejects reserved names.

[Account sign-in](../../accounts/README.robot.md#oauth-callback) checks the return
address, requests the permissions and handles the provider reply. A valid
configuration alone grants no permission to contact an endpoint.

## Review

Import `oauthPolicyCurrent` from `@opencrane/tools-credentials-oauth/policy`.
An exact policy revision matches. For a personal account only, the saved revision
may also match the publication revision if the tool review is still current.
See the [policy check](src/oauth-policy.ts).

## Refresh and replay

Import `connectionOperationId`, `oauthConfirmationId`, `oauthRefreshDue` and
`refreshedOAuth` from
`@opencrane/tools-credentials-oauth/refresh`. The
[renewal checks](src/oauth-refresh-fold.ts) use a one-minute lead time. Derive an
operation ID from the silo, stream subject and change reference in that order.
Use `RefreshHistory` and `SavedAccount` from
`@opencrane/tools-credentials-oauth/refresh/types` when supplying the recorded
attempt, claim and previous activation for replay.
For both sign-in and renewal, `oauthConfirmationId` takes the silo, subject
and original claim ID. Derive the result ID from `<claimId>-result`, then
derive the activation ID from `<resultId>-confirm` on the same stream.
Check [recorded examples](../history/test/confirmation.test.ts) before changing either step. Reject a
different account, event type or saved replacement.

## Checks

The [settings examples](test/configuration.test.ts) check the limits on digests,
scope lists and individual permissions. They distinguish operator settings
from the stricter tool names allowed in a request.

The [personal selection cases](../../../../tests/integration/models/account-selection/test/oauth-selection.test.ts)
and [company cases](../../../../tests/integration/models/accounts/test/company-selection.test.ts) cover the
two revision rules. The [renewal cases](../../../../apps/server/test/connections/oauth/refresh/personal-oauth-refresh.test.ts)
exercise the worker and replay against disposable services.

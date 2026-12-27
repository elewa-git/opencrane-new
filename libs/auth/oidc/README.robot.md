# Browser sign-in contract

## Settings

Load validated settings through `@opencrane/auth/config`. The
[session guide](../main/README.robot.md#configuration-and-verification)
describes organisation checks, claim names and cookie lifetime. Keep the
sign-in secret on Server. The local provider uses plain HTTP only for tests.

## Provider exchange

Import `buildLoginRedirect`, `completeLogin`, `buildLogoutUrl` and
`OidcLoginError` from `@opencrane/auth-oidc`. The
[provider client](src/oidc-client.ts) is the only product module allowed
to import `openid-client`. Discovery is shared per settings object.
Failed discovery is discarded. A new request can discover the provider again.

Keep the `state`, `nonce` and proof key (`codeVerifier`) from `LoginRedirect`
in the [flow cookie](../flow/src/flow.ts). These fields make up
`LoginVerification`. Import both types from `@opencrane/auth-oidc/types`.
Return only the redirect URL to the browser. `completeLogin` checks the
callback against the original values, validates the provider response and
requires a subject and an allowed organisation. It uses the fixed
`differentOrganisation` message when the identity does not belong here.
Server can translate it into a public reason without copying provider details.

## Session

The provider’s list of roles contributes only its string entries.
A role object contributes its keys. Other shapes grant no roles.
Use the signed `auth_time` in whole seconds for fresh sign-in checks.
A missing time becomes zero. The session expires at the earlier of token
expiry and the configured session limit.
See [email and verification fields](../main/README.robot.md#sign-in-email-claims)
for the claims stored in the session.

## Local return paths and sign-out

Import `sanitizeReturnTo` from `@opencrane/auth-oidc/return-to`. It keeps
the path, search and fragment for a local destination. It returns `/` for
missing or invalid input, a different origin or a path that would begin
with `//` after URL parsing.

Pass the encrypted session’s `idToken` to `buildLogoutUrl`. Send the URL
only as the 303 `Location` header after a native form POST. Never expose
it through JSON, page JavaScript or logs. Zitadel ends all accounts in
the current browser. Missing tokens, missing end-session endpoints and
provider failures yield `null`. Server still ends its own session.

## Verification

Use the [loopback provider](../../../tests/fixtures/auth/README.md).
The [tests](test/README.md) check accepted and refused sign-ins and return paths.
[Server tests](../../../apps/server/test/identity/sessions/logout-contract.test.ts)
check which provider addresses may be returned to the browser.

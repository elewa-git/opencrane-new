# Connection registration checks

## Records to supply

Read the complete ordered registration history before calling either reader.
The [tool policy reader](../../review/src/choices.ts) supplies the publication
and approval state. Callers enforce membership, grants, current revisions and
deadlines. These checks do not open a connection or read any credential.

## Server status

Use `connectionServer` from `@opencrane/tools-credentials-registration/server`.
The default account mode is `personal`. Pass `company` for a company account.
Require a published policy with this account mode and connection ID, a
review later than the most recent registration, discovery or tool change,
and a digest of the registered remote address. Keep the review expiry,
registration revision, stream position and policy revision separate.

Use `latestRegistration` to find the last registration in the supplied records.
Use `connectionEndpointDigest` for a single registration. Hash its exact
remote address string with the [shared digest](../../../events/digest/README.md).
A missing address or a different source has no digest. The digest identifies
the address and does not make a network request safe.

## Identity review

Import `reviewedIdentity` and `identityEvidence` from
`@opencrane/tools-credentials-registration/identity`. Without a named tool,
`reviewedIdentity` returns no evidence. With one, require a published personal
server and the reviewed, read-only tool with an explicit zero cost. Require
a URL on the last remote registration. Keep the server position, requested
tool revision and catalogue digest with the approved destination.

Call `identityEvidence` only after [Gateway](../../../../apps/agent-gateway/src/credentials/README.md)
has verified the account subject. Bind it to the registered issuer and
reviewed tool. A bearer account receives no OAuth scopes.

## Safe refusal

Use `BearerIdentityRefused` and `unavailableIdentity` from
`@opencrane/tools-credentials-registration/refusal` for a failed verification.
The class lets Server distinguish a refused identity check. The safe message
does not identify the credential or the underlying cause. This entry imports
no policy, profile or credential readers.

## Checks

[Identity tests](test/identity.test.ts) supply a saved policy to check the
identity rules separately from projection behaviour.
[Server tests](test/server.test.ts) distinguish a replacement catalogue from
an unchanged inspection. They check both account modes with a fixed address digest.
The
[personal save tests](../../../../tests/integration/models/credential-custody/test/bearer-connections.test.ts)
and [company account tests](../../../../tests/integration/models/accounts/test/company-opt-in.test.ts)
exercise the readers with the real policy.

# Connection record contracts

## Account activation

Use [account records](src/accounts.ts) from `@opencrane/events-connections/accounts`.
Use `AccountEventType` to identify a creation or refresh. The `ActivationReason`
distinguishes the first bearer token, a rotation and confirmed sign-in.
Use `connectionSubjectSchema` to check a returned identity before storing a key.
A subject must contain 1 to 255 printable ASCII characters with no spaces.
A personal profile can predate the activation fields. When present, the
fields must describe a complete bearer or OAuth activation.
Use `connectionCreatedDataSchema` when replaying records that can predate activation.
Use `personalCreationSchema` to require an activation before confirming a saved
revision, comparing generations or reporting an account identity.
`personalConnectionCreation` checks the original user, server and profile
against the stream before a projection uses the activation.
A company credential also needs its registration and opt-in revisions.
Use `connectionCreatedRecordSchema` for all three creation records. Use
`connectionRefreshedRecordSchema` to check a refresh against the rules for
its recorded owner.

## Profile choices

`CompanyProfileStatus` describes the saved account history. An inconsistent history
is unavailable. Saving a bearer token leaves its identity unverified. A confirmed
OAuth sign-in verifies the saved generation. In every case, check current access
and the credential version before using the account.

Read `ConnectionOwner` from [identifiers](src/identifiers.ts) through
`@opencrane/events-connections/identifiers`. A company choice never marks a
member's personal account as selected, even if both have the same profile ID.

Use [profile records](src/profiles.ts) from `@opencrane/events-connections/profiles`.
Use `ProfileEventType` for the change, `ProfileAction` for a selection or clear
and `ProfileReason` for the reason a profile was blocked or a change closed.
`connectionSelectedDataSchema` checks which revision a member selected.
A company selection also records the silo, generation and account digest.
Use `ProfileControl` for the two commands that end access. The owner can revoke
a profile and an administrator can disable it. `ProfileControlResult` names the
corresponding reply after the server has confirmed the saved change.

Clearing a choice carries no profile. An administrator can disable a profile
without deleting a credential. The [saved changes](../../tools/records/src/mcp-events.ts)
use separate records for an owner revoking a profile and an administrator
disabling one.

## Sign-in settings and consent attempts

Import [the OAuth checks](src/oauth.ts) from `@opencrane/events-connections/oauth`.
Use `OAuthEventType` for the change, `OAuthConfigurationStatus` for the saved
settings and `OAuthExchangePurpose` to distinguish consent from renewal.
`mcpOAuthConfigurationDataSchema` checks the server and change identifier.
A `changing` record has no digest. A `ready` record needs the digest of the saved settings.

A recorded OAuth attempt identifies its exact generation or expected position.
A worker claiming an exchange must name the worker and purpose. A saved claim
alone cannot establish whether a provider received the request.

## Accepted references

Import [secretRefSchema](src/secret-reference.ts) directly from
`@opencrane/events-connections/secret-reference`. Each `secretRef` starts
with `secret:` followed by one or more ASCII letters, digits, underscores
or hyphens. The schema rejects whitespace and preserves the input string.

## Caller checks

The schema checks spelling only. The caller checks whether the named
credential exists and whether a particular account may use it.
The [event tests](../../../../tests/events/registry/test/security-rules.test.ts) exercise the
field in saved connection and provider examples.

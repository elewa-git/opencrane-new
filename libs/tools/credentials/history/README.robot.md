# Rebuild a personal tool profile and the recorded account choice

## Input and output

Use `profileSubject` from `@opencrane/tools-credentials-history/personal`
with the recorded `userId`, `serverId` and `profile` to identify the account
stream for sign-in and renewal. Keep it separate from the member's choice
of account for the same server.

Use `foldConnection` from `@opencrane/tools-credentials-history/personal` with the
complete, ordered events from one personal profile. Supply an empty array if
the profile is absent. The reader performs no storage or network calls.

`sequence` tracks the last observed record. An invalid record clears the
usable reference. `saved_unverified` identifies a bearer profile that the
caller still needs to check. OAuth data can be present with status
`unavailable` because it requires separate selection and renewal checks.
Do not use a saved reference alone as permission to release a credential.

## Saved choices

Use `Selection` from `@opencrane/tools-credentials-history/types` for the
[recorded choice](../../../events/connections/main/src/profiles.ts) of
a personal or company account. A clear request has no profile revision.
Use `selectionSubject`, `validSelectionIdentity` and `foldConnectionSelection`
from `@opencrane/tools-credentials-history/selection`. Pass the saved rows from
one `connection-selection-<user>-<server>` stream in their original order.

Require a human principal matching the user, an event from Server and the
command ID digest for that silo and stream. A company choice also names the
silo. Keep the highest position seen. Clear the choice after an invalid,
repeated or out-of-order row. A later selection must name the last position.
Callers still check current membership, grants and account availability.

## Verified accounts

Require [activation data](../../../events/connections/main/README.robot.md#account-activation).
The personal subject, principal, actor, operation and expected sequence must
match. Use `sameBindings` when comparing two saved records for the same owner,
profile, connection, server and endpoint. A rotation must also preserve the
[verified account identity](../profiles/README.robot.md#identity) when present.

## Sign-in and renewal

The first sign-in requires the request, exchange claim and saved result in
that order. Match the subject, member, silo, command and recorded deadlines.
Derive the [confirmation ID](../oauth/README.robot.md#refresh-and-replay)
from the expected claim on this profile before accepting the saved account.
A later renewal uses the saved attempt and claim in
[`RefreshHistory`](../oauth/src/oauth-refresh.types.ts). The
[renewal check](../oauth/README.robot.md) decides whether the refreshed
record belongs to that generation.

## Closure

Require a closure from the Models service after the previous operation expires.
It must match the stream, position and next generation. Keep the closed
operation ID and generation so a delayed replacement cannot use them again.

## Checks

[Choice examples](test/selection.test.ts) cover duplicate records after a clear,
the member, source, stream identity and sequence check.
[Recorded confirmations](test/confirmation.test.ts) keep the consent and
renewal IDs independent of the current calculation. Check that each claim
accepts only its own confirmation. [Bearer saves](../../../../tests/integration/models/credential-custody/test/bearer-connections.test.ts) exercise
rotation and closure. [Personal accounts](../selection/test/personal-account.test.ts)
check identity changes independently of the selection rule.
[OAuth selection](../../../../tests/integration/models/account-selection/test/oauth-selection.test.ts) checks
sign-in and renewal. [Account lookups](../../accounts/README.robot.md#own-saved-profile-metadata)
still require the member's current access before showing the rebuilt profile.

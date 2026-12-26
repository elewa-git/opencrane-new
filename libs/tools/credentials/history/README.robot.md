# Rebuild one personal tool profile

## Input and output

Use `foldConnection` from `@opencrane/tools-credentials-history/personal` with the
complete, ordered events from one personal profile. Supply an empty array if
the profile is absent. The reader performs no storage or network calls.

`sequence` tracks the last observed record. An invalid record clears the
usable reference. `saved_unverified` identifies a bearer profile that the
caller still needs to check. OAuth data can be present with status
`unavailable` because it requires separate selection and renewal checks.
Do not use a saved reference alone as permission to release a credential.

Use `Selection` from `@opencrane/tools-credentials-history/types` for the
[recorded choice](../../../events/connections/main/src/profiles.ts) of
a personal or company account. A clear request has no profile revision.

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

[Recorded confirmations](test/confirmation.test.ts) keep the consent and
renewal IDs independent of the current calculation. Check that each claim
accepts only its own confirmation. [Bearer saves](../../../models/main/test/bearer-connections.test.ts) exercise
rotation and closure. [Personal accounts](../selection/test/personal-account.test.ts)
check identity changes independently of the selection rule.
[OAuth selection](../../../models/main/test/oauth-selection.test.ts) checks
sign-in and renewal. [Account lookups](../../accounts/README.robot.md#own-saved-profile-metadata)
still require the member's current access before showing the rebuilt profile.

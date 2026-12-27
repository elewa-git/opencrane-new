# Personal profile checks

## Identity

Use [account](src/account.ts) through `@opencrane/tools-credentials-profiles/account`.
`connectionAccount` returns the OAuth account on confirmation and otherwise checks
the optional bearer verification. `verifiedBearerAccount` never returns OAuth data.
`sameAccountIdentity` requires identical issuer and subject strings. A missing
verified account does not by itself indicate a change of identity.
`sameSavedAccount` allows that case. A caller still has to require verification
before offering or releasing a credential.

`selectedProfileMatches` compares the user, server, profile and connection IDs.
It does not check freshness. The caller still checks the selected revision and
the reviewed scopes and tool policy before using the account.

## Conditional write

Use [append](src/append.ts) through `@opencrane/tools-credentials-profiles/append`.
Import [the access check and inputs](src/profile.types.ts) from
`@opencrane/tools-credentials-profiles/types` when preparing the write.
Finish remote verification and staging before calling `appendConnection`.
The access check must cover the member and the per-server control stream even
when the caller supplied an additional access check. Require an active member
and refuse any saved administrative block before returning an existing receipt.

For a new write, require a current tool registration and the expected profile
sequence. Reuse the access deadline and the earlier of the command and server
expiry. Compare the previously observed `connection-*` sequence during the
conditional append. When the caller supplies an access check, run it and the
server check again inside that append.

## Confirmation

Read only the recorded position after a successful append. The read has its own
ten-second limit. Require `personalCreationSchema` from the
[account records](../../../events/connections/main/README.robot.md#account-activation)
before reporting a generation. Verify the event ID, silo, stream, type, command ID, human
principal and data before returning the saved sequence, generation, change
reference and verification status. Read `verified` and `saved_unverified` from
[the saved key contract](../../../protocol/tools/personal/src/personal-connections.ts).
A failed confirmation cannot prove that the
write was absent. Resolve a retry against its original event.

## Checks

[Profile checks](test/profile.test.ts) compare issuer, subject and the original
command fields without opening a credential.
[Bearer connection tests](../../../../tests/integration/models/credential-custody/test/bearer-connections.test.ts)
exercise the real conditional write and its recovery.
[Personal account tests](../selection/test/personal-account.test.ts)
check that a changed identity cannot take over a saved selection.

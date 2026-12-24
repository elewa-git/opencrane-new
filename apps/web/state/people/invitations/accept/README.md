# Accepting an invitation

Let the signed-in recipient confirm the account named in the invitation.

## What it is responsible for

Check the link and session before accepting a display name. Keep a lost reply separate
from an explicit refusal. Open the workspace only after a confirmed result.

## Main files

[InvitationJoinStore](invitation-join.store.ts) manages one acceptance. [Invitation
details](invitation-join.types.ts) relate the link, draft name and command ID.

## How it connects

The [join page](../../../../src/app/features/people/invitations/README.md) supplies the
link. An administrator [issues it](../README.md) in a separate visit.

## How to run or test it

Run the [People tests](../../README.md#how-to-run-or-test-it). [Acceptance
tests](invitation-join.store.spec.ts) check cancellation, separate visits and overlong
names.

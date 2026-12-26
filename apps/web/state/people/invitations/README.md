# Issuing invitations

Prepare an invitation link for an administrator to send.

## What it is responsible for

Validate the address and role. Keep the original command ID after a lost reply. Show only
a checked link and its expiry.

## Main files

[InviteStore](invite.store.ts) follows the draft through submission and recovery.
[Invitation types](invite.types.ts) keep the drawer steps and refusal messages together.

## How it connects

The [drawer](../../../src/app/features/people/elements/README.md) handles copying. The
administrator sends the link. The recipient [accepts it](accept/README.md) after signing
in.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](invite.store.spec.ts) check malformed replies and recovery without a second
submission.
[Focus tests](invite-focus.store.spec.ts) check that an unavailable action cannot
replace the button that opened the drawer.

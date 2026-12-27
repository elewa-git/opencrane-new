# Issuing invitations

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [People state and requests](../README.md) › Issuing invitations

**Inviting someone to join**

Enter address and role → **Create the invitation link** → Send it to them

A new colleague needs a link before they can join the organisation. This part checks the
address and role, then prepares a link for the administrator to send. The recipient accepts
it after signing in.

## What it is responsible for

Validate the address and role. Keep the original command ID after a lost reply. Show only
a checked link and its expiry.

## Main files

[InviteStore](invite.store.ts) follows the draft through submission and recovery.
[Invitation types](invite.types.ts) keep the drawer steps and refusal messages together.

## How it connects

The invitation drawer shows the checked link and expiry, and handles copying.

The [drawer](../../../src/app/features/people/elements/README.md) handles copying. The
administrator sends the link. The recipient [accepts it](accept/README.md) after signing
in.

### Business logic

- The administrator sends the link themselves.
- If a reply is lost, the original request is checked without a second submission.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](invite.store.spec.ts) check malformed replies and recovery without a second
submission.
[Focus tests](invite-focus.store.spec.ts) check that an unavailable action cannot
replace the button that opened the drawer.

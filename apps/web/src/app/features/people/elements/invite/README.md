# Invitation drawer

Let an administrator create a link to send to a new member.

## What it is responsible for

Pass the address and role to the invitation store. Handle keyboard focus, copy the link
when requested and keep it selectable when clipboard access fails.

## Main files

The [drawer](invite-panel.component.ts) connects the [form](invite-panel.component.html)
to the active invitation.

## How it connects

The [directory](../../directory/README.md) supplies permission to invite. The
[invitation store](../../../../../../state/people/invitations/README.md) checks the
request and keeps its command ID for recovery. The separate
[focus store](../../../../../../state/people/dialogs/README.md) remembers the opening button.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). [Drawer
tests](invite-panel.component.spec.ts) check invitation and copy actions.

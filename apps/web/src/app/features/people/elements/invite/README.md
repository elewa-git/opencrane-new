# Invitation drawer

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [People and groups](../../README.md) › [People lists and forms](../README.md) › Invitation drawer

**Inviting a new member**

Open the invitation drawer → **Create and copy a link** → Send it to the new member

An invited person needs a link to accept their invitation. An administrator enters the
person's address and role here, then copies the link to send to them.

## What it is responsible for

Pass the address and role to the invitation store. Handle keyboard focus, copy the link
when requested and keep it selectable when clipboard access fails.

## Main files

The [drawer](invite-panel.component.ts) connects the [form](invite-panel.component.html)
to the active invitation.

## How it connects

The directory supplies permission to invite, and the invitation store checks the request and
keeps its reference for recovery.

The [directory](../../directory/README.md) supplies permission to invite. The
[invitation store](../../../../../../state/people/invitations/README.md) checks the
request and keeps its command ID for recovery. The separate
[focus store](../../../../../../state/people/dialogs/README.md) remembers the opening button.

### Business logic

```mermaid
flowchart TD
  decision{"Did copying work?"} -->|Yes| yesPath["Send the copied link"]
  decision -->|No| noPath["Select the link by hand"]
```

- The link is copied only when requested.
- If clipboard access fails, the link stays selectable so it can be copied by hand.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). [Drawer
tests](invite-panel.component.spec.ts) check invitation and copy actions.

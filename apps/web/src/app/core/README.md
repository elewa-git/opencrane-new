# Browser helpers

Pages use these helpers to show the organisation name, offer settings links
and move between screens.

## What it is responsible for

Read public installation details and change the browser address. Keep these
browser operations out of the decisions about people and conversations.

## Main files

- [Chat setup choices](chat/README.md) give the browser the service and account issues
  that can prevent a member starting chat.
- [Presentation states](presentation.types.ts) name messages that screens and
  stores share without loading a whole component.
- [Copy text](clipboard.ts) passes a button request to the browser. The caller handles
  permission failure and decides whether to offer keyboard selection.
- [Organisation menu](organisation-menu.ts) uses the
  [member roles](../../../../../libs/protocol/people/updates/README.md)
  to decide who sees setup links.
  Server checks permission again when someone follows a link.
- [Organisation name](organisation-name.ts) reads the public name supplied by the installation.
- [Navigation](navigate.ts) supplies browser navigation and links that change the chat address
  without reloading.

## How it connects

[Invitations](../features/people/elements/invite/invite-panel.component.ts) and
[code in messages](../features/conversations/markdown/README.md) use the same clipboard.
[Sign-in](../features/identity/sign-in/README.md) uses navigation.
[Connection state](../../../state/connection/README.md) handles live updates
and lets a page cancel a delayed read.

## How to run or test it

Run the [sign-in tests](../features/identity/sign-in/sign-in.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='app/features/identity/sign-in/*.spec.ts'
```

# Assistant session navigation

Find a shared or personal session, open a new draft or reach the current account.

## What it is responsible for

Show the same sessions in the desktop rail and phone menu. Show account controls in
only one place while the menu is open. Keep search and keyboard focus in the workspace.

## Main files

- [Navigation](session-navigation.component.ts) reads the current session and saved rows.
- [Template](session-navigation.component.html) groups the rows and offers another try if loading fails.
- [Keyboard shortcuts](session-shortcuts.directive.ts) ask the workspace to start a draft
  or find a session, leaving open dialogs in charge of keyboard input.
- [Styles](session-navigation.component.css) keep the selected row and session status visible.

## How it connects

Read the [chat session](../../../../../../state/conversations/session/chat-session.store.ts)
provided by the [workspace](../workspace.component.ts). Selecting a row sends its identifier
back to the workspace. The menu never starts another connection.

## How to run or test it

Run the [navigation tests](../panel/navigation.spec.ts) and the [shortcut check](session-shortcuts.directive.spec.ts)
from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/panel/navigation.spec.ts \
  --include=src/app/features/conversations/workspace/navigation/session-shortcuts.directive.spec.ts
```

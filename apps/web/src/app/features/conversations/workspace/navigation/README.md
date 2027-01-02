# Assistant session navigation

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Assistant session navigation

**Working with an assistant**

Enter the workspace → **Find or start a session** → Continue the conversation

Someone with several chats needs a quick way back to the right one. This menu lists shared
and personal sessions, opens a new draft and leads to the current account on both desktop
and phone.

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

When someone selects a row, the menu tells the workspace which session to open and leaves
the connection to it.

Read the [chat session](../../../../../../state/conversations/session/chat-session.store.ts)
provided by the [workspace](../workspace.component.ts). Selecting a row sends its identifier
back to the workspace. The menu never starts another connection.

### Business logic

- Account controls appear in only one place while the phone menu is open.
- If the session list fails to load, the member can try again.
- Keyboard shortcuts leave an open dialog in charge of what the person types.

## How to run or test it

Run the [navigation tests](../panel/navigation.spec.ts) and the [shortcut check](session-shortcuts.directive.spec.ts)
from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/panel/navigation.spec.ts \
  --include=src/app/features/conversations/workspace/navigation/session-shortcuts.directive.spec.ts
```

# Workspace header

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Workspace header

**Working with an assistant**

Open a conversation → **Check its title and status** → Answer a waiting decision

A member with several chats needs to know which one is open and whether it needs their
attention. The header shows the conversation title and reply status, with buttons for the
session menu and side panel.

## What it is responsible for

Show the title, current reply status and controls for the session menu and panel.
Keep the navigation button available for keyboard focus when the phone menu closes.

## Main files

- [Header](workspace-header.component.ts) reads the active session and existing panel state.
- [Template](workspace-header.component.html) gives a pending decision priority over progress.
- [Styles](workspace-header.component.css) place the status below the title on a phone.

## How it connects

The workspace supplies a title that accounts for lost access, and the header reads the
active session to show its status.

The [workspace](../workspace.component.ts) passes a title that accounts for lost access.
The [close review](../../elements/close/close-review-dialog.component.ts) still asks for
confirmation before sending a close command.

### Business logic

```mermaid
flowchart TD
  decision{"Decision waiting?"} -->|Yes| yesPath["Show that a decision is waiting"]
  decision -->|No| noPath["Show reply progress"]
```

- A pending decision appears ahead of reply progress, so the member can see that an answer
  is needed.
- Closing a session still requires confirmation before the command is sent.

## How to run or test it

Use the [navigation tests](../panel/navigation.spec.ts) to check the menu and keyboard focus.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/panel/navigation.spec.ts
```

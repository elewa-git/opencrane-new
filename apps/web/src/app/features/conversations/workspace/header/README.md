# Workspace header

Identify the active conversation and tell the member when a decision is waiting.

## What it is responsible for

Show the title, current reply status and controls for the session menu and panel.
Keep the navigation button available for keyboard focus when the phone menu closes.

## Main files

- [Header](workspace-header.component.ts) reads the active session and existing panel state.
- [Template](workspace-header.component.html) gives a pending decision priority over progress.
- [Styles](workspace-header.component.css) place the status below the title on a phone.

## How it connects

The [workspace](../workspace.component.ts) passes a title that accounts for lost access.
The [close review](../../elements/close/close-review-dialog.component.ts) still asks for
confirmation before sending a close command.

## How to run or test it

Use the [navigation tests](../panel/navigation.spec.ts) to check the menu and keyboard focus.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/panel/navigation.spec.ts
```

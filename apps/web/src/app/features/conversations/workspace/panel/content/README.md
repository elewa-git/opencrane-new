# Session tab contents

Show saved files, tool activity or memory for the selected conversation.

## What it is responsible for

Use the same tab contents in the desktop panel and phone drawer. Keep screenshots and
file previews with the current session and hide its live view when the session closes.

## Main files

- [Session panel](session-panel.component.ts) uses the existing workspace stores.
- [Template](session-panel.component.html) shows the selected tab and available actions.
- [Styles](session-panel.component.css) arrange files, screenshots and tool activity.

## How it connects

The [workspace](../../workspace.component.ts) owns the selected tab and controls focus.
The panel asks it to show a command in the transcript so the phone drawer closes first.

## How to run or test it

Run the [navigation](../navigation.spec.ts) and [activity](../workspace-activity.spec.ts) tests.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/panel/**/*.spec.ts
```

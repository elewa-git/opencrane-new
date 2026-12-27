# Session tab contents

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Conversations](../../../README.md) › [Assistant workspace](../../README.md) › [Assistant side panel](../README.md) › Session tab contents

**Following an assistant's work**

Choose a panel tab → **View files, activity or memory** → Return to the transcript

A member may need a saved file, a record of tool activity or a remembered fact while
chatting. This part of the side panel shows whichever one they select, with the same
contents on desktop and phone.

## What it is responsible for

Use the same tab contents in the desktop panel and phone drawer. Keep screenshots and
file previews with the current session and hide its live view when the session closes.

## Main files

- [Session panel](session-panel.component.ts) uses the existing workspace stores.
- [Template](session-panel.component.html) shows the selected tab and available actions.
- [Styles](session-panel.component.css) arrange files, screenshots and tool activity.

## How it connects

The workspace controls the selected tab and, on a phone, closes the drawer before showing a
command in the transcript.

The [workspace](../../workspace.component.ts) owns the selected tab and controls focus.
The panel asks it to show a command in the transcript so the phone drawer closes first.

### Business logic

- Screenshots and file previews stay with the current session.
- Closing the session hides its live view.

## How to run or test it

Run the [navigation](../navigation.spec.ts) and [activity](../workspace-activity.spec.ts) tests.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/panel/**/*.spec.ts
```

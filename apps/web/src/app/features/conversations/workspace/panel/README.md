# Assistant side panel

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Assistant side panel

**Following an assistant's work**

Notice a tool call → **Open it in the panel** → Inspect its details

When an assistant uses a tool, a member may want to see what happened and whether approval
was given. The side panel shows that activity beside the chat, with tabs people can change
using the arrow keys.

## What it is responsible for

Keep tab focus and the visible selection together. Present the recorded activity
and approval status using the layout of the current workspace.

## Main files

- [Tab controls](panel-tab-keyboard.ts) select the next available tab with the arrow keys.
- [Panel styles](panel.css) arrange the desktop header and tabs.
- [Session panel](content/README.md) shows the selected files, activity or memory.
- [Workspace header](../header/README.md) keeps the pending decision visible.

## How it connects

The workspace responds when someone uses the panel and remembers the selected tab. A tool
activity line in the transcript can open the matching details.

The [workspace](../workspace.component.ts) handles browser events. It loads
[workspace styles](../workspace.component.css) in order for the transcript, panel and tool details. The
[panel state](../../../../../../state/conversations/workspace/workspace-panel.store.ts)
keeps the selected tab. A [tool activity line](../activity/README.md) can open its details.

### Business logic

- Keyboard focus and the visible tab move together.
- A pending decision stays visible in the workspace header.

## How to run or test it

Run [navigation](navigation.spec.ts) and [activity](workspace-activity.spec.ts)
checks together to cover phone layouts and returning focus to the right tool call.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/panel/**/*.spec.ts'
```

# Assistant side panel

Move between tabs and follow the same tool call from the panel or the transcript.

## What it is responsible for

Keep tab focus and the visible selection together. Present the recorded activity
and approval status using the layout of the current workspace.

## Main files

- [Tab controls](panel-tab-keyboard.ts) select the next available tab with the arrow keys.
- [Panel styles](panel.css) arrange the desktop header and tabs.
- [Session panel](content/README.md) shows the selected files, activity or memory.
- [Workspace header](../header/README.md) keeps the pending decision visible.

## How it connects

The [workspace](../workspace.component.ts) handles browser events. It loads
[workspace styles](../workspace.component.css) in order for the transcript, panel and tool details. The
[panel state](../../../../../../state/conversations/workspace/workspace-panel.store.ts)
keeps the selected tab. A [tool activity line](../activity/README.md) can open its details.

## How to run or test it

Run [navigation](navigation.spec.ts) and [activity](workspace-activity.spec.ts)
checks together to cover phone layouts and returning focus to the right tool call.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/panel/**/*.spec.ts'
```

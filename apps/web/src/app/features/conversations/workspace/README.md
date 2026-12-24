# Assistant workspace controls

Start with a suggested message or follow an assistant's activity while it works.

## What it is responsible for

Show suggestions, tool activity and notices about connection loss or a turn
that runs without private Memory. Leave sending and recovery to the current session.

## Main files

The [draft suggestions](draft-welcome.component.ts) offer text to edit before sending.
The [activity panel](activity-panel.ts) identifies the expanded action in this
conversation. The [activity row](tool-activity-line.component.ts) shows details
or opens the original consent notice.

## How it connects

The [workspace](../../../chat/README.md) supplies the saved turns and handles
focus when a drawer closes. The [transcript](../../../../../state/conversations/chat-state.ts)
supplies the saved tool labels and results.

## How to run or test it

Run the activity checks and the [draft tests](session-drafts.spec.ts) from
the repository root. They open the workspace to check the selected session.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='app/features/conversations/workspace/*.spec.ts' --include='app/chat/workspace-activity.spec.ts'
```

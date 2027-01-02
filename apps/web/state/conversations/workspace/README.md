# The assistant workspace panel

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › The assistant workspace panel

**Following an assistant's work**

Open an assistant chat → **Inspect a tab or tool** → Return to the message box

While an assistant works, a member may open a side panel to look at its tools or preview a
file. This part remembers the open tab, the visible details and the place to return to.

## What it is responsible for

Remember the desktop panel when the screen narrows. Close protected details
when the conversation changes. Discard late activity replies for the previous session.

## Main files

The [workspace panel](workspace-panel.store.ts) controls navigation and previews.
The [activity panel](activity-panel.store.ts) reads recorded tools and details.
The [focus store](workspace-focus.store.ts) remembers where to return after a menu or a delay.
The [scroll store](transcript-scroll.store.ts) ties the visible position to one earlier page.
The [workspace types](workspace.types.ts) describe the required session data.

## How it connects

The workspace supplies the current chat, and the panel controls handle the keyboard and
return focus after a selection.

The [workspace](../../../src/app/features/conversations/workspace/README.md)
supplies its current chat. The [panel controls](../../../src/app/features/conversations/workspace/panel/README.md)
handle keyboard events and return focus after a selection.

### Business logic

```mermaid
flowchart TD
  decision{"Did the conversation change?"} -->|Yes| yesPath["Close protected details"]
  decision -->|No| noPath["Keep the current view"]
```

- The panel chosen on a wide screen is remembered when the screen narrows.
- Late activity replies for the previous session are discarded.

## How to run or test it

The [history tests](../../../src/app/features/conversations/workspace/session/workspace-history.spec.ts)
check scroll position through live updates, empty pages and conversation changes.
The [session tests](../../../src/app/features/conversations/workspace/session/workspace-session.spec.ts)
check when the member should return to the message box after computer recovery.
Run the [panel checks](../../../src/app/features/conversations/workspace/panel/README.md) on desktop and phone layouts.

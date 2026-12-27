# Finding saved conversations

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Finding saved conversations

**Returning to a conversation**

Open the workspace → **Find a saved conversation** → Continue the chat

A member coming back to yesterday's work needs to find the right chat quickly. This part
keeps recent and archived conversations in order and lets the member search those already
loaded.

## What it is responsible for

Check each page and its cursor. Restart after a list change and remove protected
rows when access ends. Search only the conversations already loaded for this member.

## Main files

[Conversation sections](../../../../../libs/protocol/conversations/list/src/conversation-section.types.ts)
let workspace links select
recent or archived conversations without loading the list validators.

The [list store](conversation-list.store.ts) reads and refreshes saved rows.
The [list types](conversation-list.types.ts) read modes and assistant kinds
from [the checked choices](../../../../../libs/protocol/conversations/main/src/modes.ts).
They also describe list failures.
The [session search](session-search.ts) filters the loaded titles and identifiers.

## How it connects

The assistant workspace and direct chat both show this checked list and report read failures
in the same way.

The [workspace](../../../src/app/features/conversations/workspace/README.md) and
[Direct chat](../direct/README.md) use the same checked list and read failures.

### Business logic

```mermaid
flowchart TD
  decision{"Did the list change?"} -->|Yes| yesPath["Read it from the start"]
  decision -->|No| noPath["Load the next page"]
```

- The list starts again when it changes between pages.
- Search covers only conversations already loaded for this member.
- Protected rows are removed when access ends.

## How to run or test it

Run the [list checks](conversation-list.store.spec.ts) and
[session search checks](../../../src/app/features/conversations/workspace/session/session-drafts.spec.ts).

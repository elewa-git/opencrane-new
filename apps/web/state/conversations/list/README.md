# Finding saved conversations

Keep the member’s recent and archived conversations available in the right order.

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

The [workspace](../../../src/app/features/conversations/workspace/README.md) and
[Direct chat](../direct/README.md) use the same checked list and read failures.

## How to run or test it

Run the [list checks](conversation-list.store.spec.ts) and
[session search checks](../../../src/app/features/conversations/workspace/session/session-drafts.spec.ts).

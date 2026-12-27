# Conversation lists

Build one page for the signed-in member when they open or search the chat list.

## What it is responsible for

Show only the chats and titles the member may see. Include their completed
welcome if it matches their search and archive filter.

## Main files

[conversation-list.ts](conversation-list.ts) checks access before preparing
each summary. It checks again for a changed or incomplete list before returning
a cursor so hidden chats cannot affect the page the member sees.

## How it connects

The [chat routes](../routes.ts) check the member and filters. The [list reader](../../../../../libs/projections/conversations/list/README.md)
supplies candidates. [Preferences](../../../../../libs/conversations/preferences/README.md)
reads the member's saved choice for the current join. Conversations checks participation.
[Pagination](../../../../../libs/projections/pagination/README.md) signs the
cursor for that person, search and list revision. The [row contract](../../../../../libs/protocol/conversations/main/README.md)
defines the conversation marker and the closed status used to decide whether
to offer the close action.

## How to run or test it

Run the [list tests](../../../test/conversations/direct/lists.test.ts) with
`nice -n 10 npx vitest run apps/server/test/conversations/direct/lists.test.ts`.

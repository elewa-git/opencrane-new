# Conversation lists

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Conversation lists

**Finding a conversation**

Open or search chats → **Build a permitted list** → Open a chat

Finding last week's discussion starts with the chat list. This part prepares one page of
conversations for the signed-in member, using their search and archive choices and showing
only chats and titles they may see.

## What it is responsible for

Show only the chats and titles the member may see. Include their completed
welcome if it matches their search and archive filter.

## Main files

[conversation-list.ts](conversation-list.ts) checks access before preparing
each summary. It checks again for a changed or incomplete list before returning
a cursor so hidden chats cannot affect the page the member sees.

## How it connects

The chat handlers call this when a member opens or searches the list, then return the
finished page to the website.

The [chat routes](../routes.ts) check the member and filters. The [list reader](../../../../../libs/projections/conversations/list/README.md)
supplies candidates. [Preferences](../../../../../libs/conversations/preferences/README.md)
reads the member's saved choice for the current join. Conversations checks participation.
[Pagination](../../../../../libs/projections/pagination/README.md) signs the
cursor for that person, search and list revision. The [row contract](../../../../../libs/protocol/conversations/main/README.md)
defines the conversation marker and the closed status used to decide whether
to offer the close action.

### Business logic

```mermaid
flowchart TD
  decision{"May the member see this chat?"} -->|Yes| yesPath["Include its summary"]
  decision -->|No| noPath["Leave it out"]
```

- A changed or incomplete list is checked again so hidden chats cannot affect what the
  member sees.
- A completed welcome appears when it matches the search and archive filter.

## How to run or test it

Run the [list tests](../../../test/conversations/direct/lists.test.ts) with
`nice -n 10 npx vitest run apps/server/test/conversations/direct/lists.test.ts`.

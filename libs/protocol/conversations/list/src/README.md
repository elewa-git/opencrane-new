# Choosing a conversation list

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Conversation lists](../README.md) › Choosing a conversation list

**Finding a saved conversation**

Choose a list → **Check the request** → Read matching conversations

A member can switch between recent and archived conversations or return through a saved
link. The page and the link need the same name for each list. This guide covers those names
and the checks on searches, pages and changes to a conversation.

## What it is responsible for

Distinguish recent conversations from conversations the member has archived.
Check the rest of the request before any conversations are read.

## Main files

[Section names](conversation-section.types.ts) define `ConversationSection` and its type.
[Query checks](conversation-list-query.ts) accept the section, search text, page size
and token. They also match the requested section to the member's archive choice.
[Preference commands](preferences.ts) define the actions Web sends and check
the shape of a read or archive command before Server accepts it.

## How it connects

Web navigation can use the names without loading the chat page, while Server checks the
request before reading conversations.

[Web navigation](../../../../../apps/web/state/navigation/workspace/README.md)
can use these names without loading the list store or the chat page.
[Server](../../../../../apps/server/src/chat/README.md) runs the query checks.

### Business logic

```mermaid
flowchart TD
  decision{"Is the list request valid?"} -->|Yes| yesPath["Find conversations the member may see"]
  decision -->|No| noPath["Refuse the request"]
```

- The requested section is matched to the member's archive choice.
- Read and archive commands are checked before Server accepts them.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

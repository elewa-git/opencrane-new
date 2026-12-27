# Choosing a conversation list

Both the current page and links to a saved section need the same names.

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

[Web navigation](../../../../../apps/web/state/navigation/workspace/README.md)
can use these names without loading the list store or the chat page.
[Server](../../../../../apps/server/src/chat/README.md) runs the query checks.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

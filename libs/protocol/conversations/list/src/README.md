# Choosing a conversation list

Both the current page and links to a saved section need the same names.

## What it is responsible for

Distinguish recent conversations from conversations the member has archived.

## Main files

[Section names](conversation-section.types.ts) define `ConversationSection` and its type.

## How it connects

[Web navigation](../../../../../apps/web/state/navigation/workspace/README.md)
can use these names without loading the list store or the chat page.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

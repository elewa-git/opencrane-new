# Conversation messages

Web needs to distinguish a single colleague, a group and an assistant before
showing the participants in a conversation.

## What it is responsible for

Check the fields exchanged when a member opens the conversation list.
Identify saved changes in the transcript and command receipts.

## Main files

[List requests](list/README.md) name recent and archived conversations and check search filters.
[Chat list checks](main/README.md) describe each kind of conversation row.
[Transcript names](transcript/README.md) identify changes the browser can display or use as receipts.
[Session defaults](main/src/session-defaults.ts) choose the initial mode for the composer.

## How it connects

[Protocol](../README.md) combines the rows with the welcome entry and the next page
cursor. [Conversation events](../../events/conversations/README.md) supplies the
identifier and participant checks shared with replay.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-conversations` from the root.

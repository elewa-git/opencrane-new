# Conversation row fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Chat list checks](../README.md) › Conversation row fields

**Opening recent conversations**

Server marks the row kind and status → **Check which fields belong together** → Browser picks the conversation view

A direct chat and an assistant session need different details on screen. These definitions
decide which details may appear together, so the browser can choose the right view for each
conversation.

## What it is responsible for

Check which fields may appear together on a row returned by Server.

## Main files

[modes.ts](modes.ts) checks the participant, assistant and status choices.
[rows.ts](rows.ts) checks each conversation, including older assistant sessions.
[session-defaults.ts](session-defaults.ts) supplies the initial composer mode without
making an access decision.

## How it connects

The chat list uses these checks on Server's reply. The message box takes its suggested
starting mode from the same package.

[Server](../../../../../apps/server/src/chat/lists/conversation-list.ts) uses the row kind and closed status.
The [chat list](../../../chat/directory/src/directory.ts) consumes the row check.
The [package guide](../README.md) explains the roles of Server and Web.

### Business logic

- Participant, assistant and status choices must agree within a row.
- Older assistant sessions are still accepted.
- The initial composer mode is a suggestion and makes no access decision.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-conversations` from the repository root.

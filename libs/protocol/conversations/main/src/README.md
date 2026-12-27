# Conversation row fields

The browser uses each row to choose the right conversation view.

## What it is responsible for

Check which fields may appear together on a row returned by Server.

## Main files

[modes.ts](modes.ts) checks the participant, assistant and status choices.
[rows.ts](rows.ts) checks each conversation, including older assistant sessions.
[session-defaults.ts](session-defaults.ts) supplies the initial composer mode without
making an access decision.

## How it connects

[Server](../../../../../apps/server/src/chat/lists/conversation-list.ts) uses the row kind and closed status.
The [chat list](../../../main/src/chat.ts) consumes the row check.
The [package guide](../README.md) explains the roles of Server and Web.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-conversations` from the repository root.

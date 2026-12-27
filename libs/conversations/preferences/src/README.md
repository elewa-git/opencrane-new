# Personal choices for a conversation

A member's archive and read settings belong to a single join.

## What it is responsible for

Check current access before recording a preference or confirming an earlier command.

## Main files

[State](state.ts) checks the displayed message against its saved event, keeps
a summary of completed commands and reports when a choice reaches the list.

[Preference types](state.types.ts) describe the checked command, visible row
and saved choices used by the summary.

## How it connects

[Server](../../../../apps/server/src/chat/routes.ts) supplies the signed-in member
and the command checked by [Protocol](../../../protocol/conversations/list/README.md).
[Conversation access](../../main/src/participation/access.ts) checks the current join.
The [list reader](../../../projections/conversations/list/README.md) supplies visible choices.

## How to run or test it

Follow the [access and retry checks](../README.md#how-to-run-or-test-it).

# Direct chat requests

A member can send a message, check a lost reply or read a conversation.
Each operation has its own request and expected result.

## What it is responsible for

Check the HTTP status and validate the reply before returning data.
Leave the decision to retry or check a command with the calling store.

## Main files

[Chat requests](chat-api.ts) use the [result types](chat-api.types.ts)
to keep lost access separate from an unconfirmed reply.
[Command ids](command-id.ts) identify the change being checked.

## How it connects

The [list command contract](../../../../../../libs/protocol/conversations/list/README.md)
supplies the archive and read actions and their required fields.
The [page store](../page.store.ts) supplies the current visit.
[Protocol](../../../../../../libs/protocol/main/README.md) defines the replies
that [Server](../../../../../server/README.md) sends back.

## How to run or test it

Run the [request tests](chat-api.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).

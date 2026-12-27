# Direct chat requests

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Direct chat requests

**Talking with colleagues**

Choose a message action → **Ask Server and check its answer** → Update the chat

Sending a message, reading a chat and checking a lost reply each need a dependable answer
from Server. This part makes the request and checks the answer before the chat uses it.

## What it is responsible for

Check the HTTP status and validate the reply before returning data.
Leave the decision to retry or check a command with the calling store.

## Main files

[Chat requests](chat-api.ts) use the [result types](chat-api.types.ts)
to keep lost access separate from an unconfirmed reply.
[Command ids](command-id.ts) identify the change being checked.

## How it connects

The page and its stores call these requests, then decide whether to show the result, retry
or check again.

The [list command contract](../../../../../../libs/protocol/conversations/list/README.md)
supplies the archive and read actions and their required fields.
The [page store](../page.store.ts) supplies the current visit.
[Protocol](../../../../../../libs/protocol/main/README.md) defines the replies
that [Server](../../../../../server/README.md) sends back.

### Business logic

- Lost access is reported separately from a reply that could not be confirmed.
- A reply must pass its checks before any data is returned.
- The store that made the request decides whether to retry.

## How to run or test it

Run the [request tests](chat-api.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).

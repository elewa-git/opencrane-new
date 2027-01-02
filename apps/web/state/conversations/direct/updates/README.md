# Incoming conversation changes

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Incoming conversation changes

**Following a live conversation**

Open a colleague chat → **Check each incoming change** → Refresh the messages or list

While a chat is open, new messages and membership changes can arrive at any moment. This
part checks that each one belongs to the selected conversation before the screen changes.

## What it is responsible for

Create a subscription for the selected conversation. Keep participant
changes separate from messages and reject updates that belong to another chat.

## Main files

The [chat listeners](chat-listeners.ts) attach to the socket for one visit.
The page releases all three listeners before disconnecting, so closing the
socket cannot trigger a new history request for a discarded visit.

The [subscription and reader](direct-update.ts) check the incoming message.
The [update types](direct-update.types.ts) describe what the page may receive.

## How it connects

The page store uses each checked update to refresh the right list and transcript.

The [page store](../page.store.ts) uses the checked result to refresh the
right list and transcript. The [connection](../../../connection/README.md)
delivers messages and reports interruptions.

### Business logic

- Updates for another chat are rejected.
- Participant changes are handled separately from messages.
- Listeners are released before the connection closes, so a finished visit cannot trigger
  another history request.

## How to run or test it

Run the [update checks](direct-update.spec.ts) with the [Direct chat tests](../README.md).

# Incoming conversation changes

Check live messages before changing a colleague chat.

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

The [page store](../page.store.ts) uses the checked result to refresh the
right list and transcript. The [connection](../../../connection/README.md)
delivers messages and reports interruptions.

## How to run or test it

Run the [update checks](direct-update.spec.ts) with the [Direct chat tests](../README.md).

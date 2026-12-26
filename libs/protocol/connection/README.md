# Connection messages

Use a greeting to check that a WebSocket carries a message in both directions.
The same socket can also report whether a proposed event fits the catalogue.

## What it is responsible for

Check messages about the connection itself. Conversations and membership
updates each have separate checks for the data a person may receive.

## Main files

[Socket checks](checks/README.md) describes greetings, errors and event checks.
The [message list](../main/src/messages.ts) combines these with subscriptions
and live replies.

## How it connects

[Server](../../../apps/server/src/realtime/websocket.ts) owns the socket. It checks the
session and chooses a handler. These [message checks](../README.md) run inside
the caller and do not open connections or write events.

## How to run or test it

Run the [socket checks](checks/README.md#how-to-run-or-test-it) at the root.

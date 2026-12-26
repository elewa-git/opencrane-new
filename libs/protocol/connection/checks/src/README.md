# Socket requests and replies

Check greetings and catalogue requests without opening a connection.

## What it is responsible for

Reject unexpected fields and keep the proposed event intact for Server.

## Main files

[checks.ts](checks.ts) defines the message names and checks.
[checks.types.ts](checks.types.ts) derives the corresponding request and reply types.

## How it connects

[Server](../../../../../apps/server/src/realtime/websocket.ts) chooses when to echo
a greeting or validate an event. The [JSON check](../../../json/README.md)
preserves the event for the catalogue.

## How to run or test it

Run the [socket checks](../README.md#how-to-run-or-test-it) at the root.

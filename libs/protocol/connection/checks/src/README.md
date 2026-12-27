# Socket requests and replies

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Connection messages](../../README.md) › [WebSocket checks](../README.md) › Socket requests and replies

**Testing a live connection**

Send a request → **Check its fields** → Return a reply

A client can send a greeting to test its connection or ask whether an event is valid. This
guide covers the fields allowed in those requests and replies. The proposed event is kept
intact, so nothing is lost before the event catalogue compares it with its definition.

## What it is responsible for

Reject unexpected fields and keep the proposed event intact for Server.

## Main files

[checks.ts](checks.ts) defines the message names and checks.
[checks.types.ts](checks.types.ts) derives the corresponding request and reply types.

## How it connects

Server uses the checked request to decide whether to return a greeting or pass the event to
the catalogue.

[Server](../../../../../apps/server/src/realtime/websocket.ts) chooses when to echo
a greeting or validate an event. The [JSON check](../../../json/README.md)
preserves the event for the catalogue.

### Business logic

- Unexpected fields are rejected.
- These checks work without opening a connection.

## How to run or test it

Run the [socket checks](../README.md#how-to-run-or-test-it) at the root.

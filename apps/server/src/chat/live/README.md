# Chat history and live updates

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Chat history and live updates

**Following a conversation as it happens**

Open a chat → **Load history and updates** → Read the latest reply

Someone opening a chat needs the earlier messages and anything new that arrives. This part
loads the history they may read, then keeps their screen up to date as the conversation
changes.

## What it is responsible for

Read the visible history, send updates to connected members and discard
private output as soon as it no longer belongs to the active turn.

## Main files

[History](history.ts) prepares an HTTP reply. [Conversation updates](realtime.ts)
and [context updates](context-live.ts) feed subscriptions. The context
subscription checks access again after each read. Loss of permission ends
the subscription. A failed lookup allows a retry and sends the error to the
[service logger](../../../../../libs/observability/main/README.md).
[Private output](private-output.ts) delivers temporary replies to the
authorised viewer. [Dispatcher status](dispatcher-status.ts) checks the dev
stack's process marker before the first page and later subscription updates.

## How it connects

The website asks for the history once and subscribes to receive later changes.

[Chat routes](../routes.ts) answer history requests.
[WebSocket handlers](../../realtime/websocket.ts) open subscriptions.
The [personal context contract](../../../../../libs/protocol/connection/socket/README.md)
defines the request that adds the member’s budget to these updates.
[Conversations](../../../../../libs/conversations/README.md) owns the
visibility rules. See the [private reply contract](../README.robot.md#live-private-reply-clearance)
for the conditions that end a subscription.

### Business logic

```mermaid
flowchart TD
  decision{"Can the member still read this?"} -->|Yes| yesPath["Send the update"]
  decision -->|No| noPath["End the subscription"]
```

- Conversation context is checked for access after every read, and losing permission ends
  its updates.
- A failed lookup can be tried again.
- Temporary private output is discarded once it no longer belongs to the active turn.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/private-output.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/dispatcher-status.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access/chat-context-failure.test.ts
```

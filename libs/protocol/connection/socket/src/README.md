# Checking socket messages

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Connection messages](../../README.md) › [Browser WebSocket messages](../README.md) › Checking socket messages

**Keeping a member's screen current**

Choose an update → **Check the message direction** → Receive the reply

The browser and Server each send different kinds of messages over a shared connection. This
guide brings those messages into two lists, one for requests and one for replies. It also
covers how members ask for updates about their own assistant.

## What it is responsible for

Combine the checks for each direction and define the request and reply for
updates about the signed-in member’s assistant.

## Main files

- [Messages](messages.ts) lists requests and replies separately. A browser
  cannot send a server error as a request.
- [Message types](messages.types.ts) let stores distinguish the two directions before sending.
- [Chat context](chat-context.ts) checks the subscription and response,
  including whether the member asks for a budget.

## How it connects

Web and Server use the same lists, so each can recognise the messages it is allowed to
receive.

[Connection checks](../../checks/README.md), [member changes](../../../people/updates/README.md),
[chat](../../../chat/feed/src/feed.ts) and [budget summaries](../../../models/budgets/README.md)
own the individual fields. Server checks access before sending a reply.

### Business logic

```mermaid
flowchart TD
  decision{"Is this on the browser's request list?"} -->|Yes| yesPath["Let Server check access"]
  decision -->|No| noPath["Reject the message"]
```

- A request for assistant updates can also ask for the budget.
- Server checks access before it sends a reply.

<details>
<summary>Technical details</summary>

The two applications use the same message lists to agree on what may cross
their [connection](../README.md).

</details>

## How to run or test it

Run the [socket examples](../test/README.md) from the repository root.

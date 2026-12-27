# Checking socket messages

The two applications use the same message lists to agree on what may cross
their [connection](../README.md).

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

[Connection checks](../../checks/README.md), [member changes](../../../people/updates/README.md),
[chat](../../../main/src/chat.ts) and [budget summaries](../../../models/budgets/README.md)
own the individual fields. Server checks access before sending a reply.

## How to run or test it

Run the [socket examples](../test/README.md) from the repository root.

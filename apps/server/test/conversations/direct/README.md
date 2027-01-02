# Conversations between people

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Conversations between people

**Chatting with colleagues**

Open a chat with colleagues → **Send and read messages** → Close or archive the chat

Colleagues need to talk to each other without starting an assistant or spending a model
budget. These tests follow a message from one member to the others, then check closing,
reading progress and private archive choices. A failure could mean a removed person keeps
reading, a retry posts the same message twice, or an ordinary chat starts paid work.

## What it is responsible for

Check the HTTP routes and WebSocket subscriptions against saved events, the current
permissions in OpenFGA and the conversation list in PostgreSQL. Verify that a lost
reply can be recovered without sending the same message again. Ordinary messages
between people must never start work on a Computer or spend a model budget.

## Main files

- [Messages](direct-chat-http.test.ts) check who may post, read and subscribe,
  even when a person loses access while reading.
- [Closing and archive choices](closing.test.ts) cover simultaneous commands, closed
  conversations, read progress, invalid requests and returning to a group after removal.
- [Group access](groups.test.ts) compares the proposed participants with the group the
  creator reviewed. It checks what happens if membership changes during a request.
- [Lists](lists.test.ts) check ordering, search results and page boundaries, including
  what a new participant can learn about earlier activity.
- [Examples](examples.ts) name the expected events and keep all saved reply fields for
  comparison.

## How it connects

The tests act as two participants and a separate owner, then compare Server's replies with
the saved events, permissions and conversation list.

The [direct chat fixture](../../support/conversations/sessions/README.md) starts
[Server](../../../src/chat/README.md) with two participants and a separate owner.
The [chat contracts](../../../../../libs/protocol/chat/README.md) check the replies.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/direct
```

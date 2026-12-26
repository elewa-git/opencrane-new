# Conversations between people

Follow a message from one member to the others who can read it. Check that closing
a chat ends posting and that personal read and archive choices stay private.

## What it is responsible for

Check the HTTP routes and WebSocket subscriptions against saved events, the current
permissions in OpenFGA and the conversation list in PostgreSQL. Verify that a lost
reply can be recovered without sending the same message again. Ordinary messages
between people must never start work on a Computer or spend a model budget.

## Main files

- [Messages](../../direct-chat-http.test.ts) check who may post, read and subscribe,
  even when a person loses access while reading.
- [Closing and archive choices](closing.test.ts) cover simultaneous commands, closed
  conversations, read progress and returning to a group after removal.
- [Group access](groups.test.ts) compares the proposed participants with the group the
  creator reviewed. It checks what happens if membership changes during a request.
- [Lists](lists.test.ts) check ordering, search results and page boundaries, including
  what a new participant can learn about earlier activity.
- [Examples](examples.ts) name the expected events and keep all saved reply fields for
  comparison.

## How it connects

The [direct chat fixture](../../support/conversations/sessions/README.md) starts
[Server](../../../src/chat/README.md) with two participants and a separate owner.
The [chat contracts](../../../../../libs/protocol/main/README.md) check the replies.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/direct-chat-http.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/direct
```

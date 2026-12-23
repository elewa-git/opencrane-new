# Conversation choices

Before the first message, a person can select colleagues or review a group's
members. The draft keeps the exact selection that the person saw.

## What it is responsible for

Keep the group's saved position alongside the reviewed people. A list of
group names alone cannot tell the sender who will receive the message.

## Main files

[Recipient types](recipient-picker.types.ts) describe the selected people,
the group list and the membership the sender reviewed.

## How it connects

The [recipient picker](../../src/app/features/conversations/recipients/README.md) and
[direct chat](../../src/app/chat/direct-chat.ts) use the same selection.
[Protocol](../../../../libs/protocol/main/src/chat.ts) checks the replies from Server.
Server checks the group position again before saving the first message.

## How to run or test it

Run the recipient tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/recipients/*.spec.ts'
```

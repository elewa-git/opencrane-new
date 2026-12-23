# Conversations

Before sending a message, a member can review the people who will see it.
A private session with a shared assistant has a separate choice of who pays.

## What it is responsible for

Keep a colleague chat separate from a private assistant session. Show the
recipient list before a message is sent. Let a member check a pending
session before starting another one.

## Main files

- [Recipients](recipients/README.md) lists colleagues and groups for a direct chat.
- [Shared assistants](shared/README.md) confirms the assistant and its paying group.

## How it connects

The [workspace](../../chat/README.md) hosts the conversation. The
[Server chat routes](../../../../../server/src/chat/README.md) check access,
record the conversation and report the result of an earlier request.

## How to run or test it

Run both pickers from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/**/*.spec.ts'
```

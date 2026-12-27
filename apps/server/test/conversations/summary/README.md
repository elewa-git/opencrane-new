# Conversation summary tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Conversation summary tests

**Continuing a long conversation**

Build up a long chat → **Read from the saved summary** → Find an earlier message

A later turn may need an earlier message or Computer report from a long chat. These tests
check that repeated reads start after the saved summary where possible, and that earlier
facts can still be found. A separate measurement uses synthetic chats to show how much
memory the summary keeps.

## What it is responsible for

Check that a repeated read starts after the saved summary where possible.
Measure how much memory the summary keeps without holding all of the
original messages in the test.

## Main files

- [Saved message fields](chat-message-facts.test.ts) check earlier session
  defaults and how invalid fields are handled.
- [Chat summaries](chat-summary.test.ts) check the number of events read
  when a new report arrives.
- [Long replies](chat-summary-memory.test.ts) check the first saved report
  after hundreds of later replies.
- [The measurement](chat-summary-memory.ts) creates synthetic chat events
  and reports heap use and the position of the next read.

## How it connects

Server relies on the conversation library to read these saved facts when a later turn needs
them.

The [conversation library](../../../../../libs/conversations/main/README.md)
reads saved facts for Server. The tests include real NATS history and a
separate in-memory stream for the measurement.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/summary/`.
To measure two chats with 600 turns and 300 reply chunks per turn, run
`nice -n 10 npm run measure:chat:memory -w apps/server -- 2 600 300`.

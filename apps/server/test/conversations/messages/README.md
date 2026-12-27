# Chat message tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Chat message tests

**Sending a chat message**

Write a message → **Check and save it** → Read it in the chat

When a member starts a conversation or posts a message, Server must decide whether the text
can be stored. These tests check accepted messages, refused fields and text that storage
does not support. A failure could mean a bad message enters the saved history and interrupts
a later attempt to read it back.

## What it is responsible for

Exercise chat commands and reads through Server. Keep a rejected message
out of the event log so it cannot interrupt a later replay.

## Main files

- [Chat commands](chat.test.ts) check conversation names, request fields
  and saved changes.
- [Posted fields](posted-fields.test.ts) check which messages count as requests
  when a conversation closes. [Command tests](../../../../../libs/conversations/commands/test/README.md)
  cover attachment counts and plan choices.
- [HTTP requests](chat-http.test.ts) check the response and what the
  signed-in member can read next.
- [Stored text](chat-storage-text.test.ts) checks unsupported input before
  an append and follows later messages through replay.

## How it connects

The tests call the chat routes as a signed-in member, then read the event log and chat
records to confirm what was saved.

The [chat routes](../../../src/chat/README.md) use the
[conversation rules](../../../../../libs/conversations/main/README.md).
Tests read the event log in NATS and the resulting chat records to confirm
what was saved.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/messages/`.

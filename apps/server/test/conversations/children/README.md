# Side conversation tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Side conversation tests

**Starting a side conversation**

Choose your message → **Open a separate chat** → Share a reviewed answer

A person can take a message they wrote into a separate chat with an assistant, then send a
reviewed answer back to the original conversation. These tests follow that path, including
lost replies and interrupted starts. A failure could let someone start from another person's
message, show information to the wrong participant or change the audience or spending limit
on a retry.

## What it is responsible for

A side conversation is a child of the original chat. The tests check
that a person can start it only from a message they wrote and that each
participant can see the information they receive.

## Main files

- [Wire examples](wire-examples.ts) give the tests fixed examples of
  events and replies. An application change cannot silently update a test
  expectation.

- [Requests](requests/README.md) check who can start a side conversation
  and who can follow the link back to the original message.

- [Activation](activation/README.md) checks the first message and the
  spending limit before a turn can start.

- [Starting and sharing](delivery/README.md) checks a turn on the
  assistant's Computer and the reviewed answer sent back to the original chat.

- [Recovery](recovery/README.md) checks how work resumes after a lost
  reply or an interrupted start.

## How it connects

The side conversation rules check the source message, access and activation before an
assistant starts, and the tests read back the saved events.

[Server](../../../src/chat/README.md) handles incoming requests.
The [side conversation rules](../../../../../libs/conversations/main/src/turns/children/README.md)
check the source message, access and activation before an assistant may
start. The tests read back the events saved in NATS.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/`.

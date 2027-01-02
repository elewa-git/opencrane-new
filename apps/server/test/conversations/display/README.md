# Conversation display tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Conversation display tests

**Following an assistant's work**

Assistant's Computer starts → **Choose visible chat details** → Reader sees current status

Someone waiting for an assistant needs to know whether its Computer is ready, recovering or
resuming work. These tests check that the chat shows it as ready only when saved reports
support that, and that internal details of a published answer stay private. A failure could
mean a misleading status or private details on screen.

## What it is responsible for

Check that internal details of a published answer stay private. Confirm
that a Computer appears ready only after its saved reports support that
state.

## Main files

- [Visible messages](chat-display.test.ts) check how Server selects the
  content a reader can see.
- [Computer state](chat-computer-state.test.ts) checks how the display
  changes after startup, loss and recovery.

## How it connects

Server's chat handlers turn saved messages and Computer reports into the responses that the
Web app shows to readers.

The [chat handlers](../../../src/chat/README.md) use saved messages and
Computer events to prepare responses. The [Web app](../../../../web/README.md)
shows those responses to the person reading the conversation.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/display/`.

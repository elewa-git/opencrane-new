# Conversation display tests

Check the chat details that Server can show to a reader while a Computer
starts, recovers or resumes work.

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

The [chat handlers](../../../src/chat/README.md) use saved messages and
Computer events to prepare responses. The [Web app](../../../../web/README.md)
shows those responses to the person reading the conversation.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/display/`.

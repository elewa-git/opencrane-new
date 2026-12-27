# Saving a screenshot

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation file requests](../README.md) › Saving a screenshot

**Capturing an assistant's screen**

Press capture → **Confirm the save** → Find it in Files

A member can save a picture of what an assistant is showing on its screen. If the connection
drops, they cannot tell whether the picture was saved. The website keeps the original
request and asks them to check Files before trying again.

## What it is responsible for

Hold the original command reference when a reply goes missing.
Wait for the member to check Files before offering another attempt.
Discard old replies when the member leaves the conversation.

## Main files

The [capture store](screenshot-capture.store.ts) submits the request and
interprets the reply. The [states](screenshot-capture.types.ts) describe
which actions are available after a refusal or an uncertain reply.

## How it connects

The live view shows the capture status, and the Files panel checks that the result belongs
to the current conversation.

The [workspace file store](../workspace/README.md) checks the current
conversation. The [live view](../../../src/app/features/computers/live-view/README.md)
shows the status. Only the saved screenshot provides a capture time.

### Business logic

- A missing reply keeps its original reference until the member has checked Files.
- Leaving the conversation discards any late reply.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it).
The [capture tests](screenshot-capture.store.spec.ts) cover interruptions,
repeated requests and replies that arrive after a reset.

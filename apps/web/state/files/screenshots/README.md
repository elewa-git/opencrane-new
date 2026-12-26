# Saving a screenshot

When a member captures an assistant’s screen, the website needs to tell
a new save from a repeat of the same request.

## What it is responsible for

Hold the original command reference when a reply goes missing.
Wait for the member to check Files before offering another attempt.
Discard old replies when the member leaves the conversation.

## Main files

The [capture store](screenshot-capture.store.ts) submits the request and
interprets the reply. The [states](screenshot-capture.types.ts) describe
which actions are available after a refusal or an uncertain reply.

## How it connects

The [workspace file store](../workspace/README.md) checks the current
conversation. The [live view](../../../src/app/features/computers/live-view/README.md)
shows the status. Only the saved screenshot provides a capture time.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it).
The [capture tests](screenshot-capture.store.spec.ts) cover interruptions,
repeated requests and replies that arrive after a reset.

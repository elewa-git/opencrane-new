# Keyboard focus and scrolling

A member can read older messages without being pulled back to the end.
Changing chats or reviewing an assistant request can also move focus.

## What it is responsible for

Keep requests to move focus or scroll until the next render.
Remember the control that opened the assistant review for this visit.

## Main files

The [view store](direct-view.store.ts) takes each request once.
[Focus destinations](direct-focus.types.ts) distinguish the composer,
access heading and participant controls.

## How it connects

The [page store](../page.store.ts) requests a change after a read.
The [screen](../../../../src/app/features/conversations/direct/direct-chat.component.ts)
uses the rendered controls to carry out pending requests.

## How to run or test it

Run the [direct chat checks](../README.md#how-to-run-or-test-it).
Include reading older messages, switching chats and returning from a review.

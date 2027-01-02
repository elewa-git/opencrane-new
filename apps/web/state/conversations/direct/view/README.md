# Keyboard focus and scrolling

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Keyboard focus and scrolling

**Reading a colleague chat**

Open older messages → **Hold the place on screen** → Continue reading or reply

Someone reading last week's messages should not be pulled back to the newest one. This part
remembers where focus or scrolling should go, including the control that opened an assistant
review.

## What it is responsible for

Keep requests to move focus or scroll until the next render.
Remember the control that opened the assistant review for this visit.

## Main files

The [view store](direct-view.store.ts) takes each request once.
[Focus destinations](direct-focus.types.ts) distinguish the composer,
access heading and participant controls.

## How it connects

The page store asks for a move after a read, and the screen carries it out once the controls
are visible.

The [page store](../page.store.ts) requests a change after a read.
The [screen](../../../../src/app/features/conversations/direct/direct-chat.component.ts)
uses the rendered controls to carry out pending requests.

### Business logic

- Each request to move is used once, after the next time the screen is drawn.
- The control that opened a review is remembered for the current visit only.

<details>
<summary>Technical details</summary>

A member can read older messages without being pulled back to the end.
Changing chats or reviewing an assistant request can also move focus.

</details>

## How to run or test it

Run the [direct chat checks](../README.md#how-to-run-or-test-it).
Include reading older messages, switching chats and returning from a review.

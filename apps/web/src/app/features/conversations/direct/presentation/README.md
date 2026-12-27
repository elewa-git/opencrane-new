# Direct chat in the browser

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Direct and group chat](../README.md) › Direct chat in the browser

**Talking with colleagues**

Follow a saved link → **Show the chosen chat** → Read and reply

A colleague may return to a chat through a saved link or pick another one from the list.
These helpers keep the browser address matched to the open chat. They also label authors and
times and guide keyboard focus and scrolling.

## What it is responsible for

Keep the selected chat in the address, label the messages and handle
browser controls. Let the page store decide which conversation is available.

## Main files

[Addresses](direct-chat-address.ts) read and replace the selection.
[Display helpers](direct-chat-display.ts) label authors and guide keyboard
focus and scrolling.

## How it connects

The direct chat screen uses these helpers to present the selected conversation, while the
page itself starts every request.

The [conversation screen](../direct-chat.component.ts) supplies the
selected rows and [colleague names](../../../../../../state/conversations/direct/participants/colleague-lookup.ts).
Only the host page starts a request.

### Business logic

```mermaid
flowchart TD
  decision{"Is the linked chat available?"} -->|Yes| yesPath["Show that conversation"]
  decision -->|No| noPath["Do not show it"]
```

- Choosing another chat updates the address to match.
- The page store decides whether the linked conversation is available to this member.

## How to run or test it

Run the [screen checks](../README.md#how-to-run-or-test-it).
Try opening a saved link and then choosing another conversation.

# Closing a private reply

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [State for a formatted reply](../README.md) › Closing a private reply

**Reading an assistant's reply**

Start a copy or drawing → **Close the private reply** → Ignore the late result

A member may close a private reply while its code is still being copied or its diagram
drawn. This part stops waiting at once, so a late result has nowhere to appear.

## What it is responsible for

Stop waiting on cancellation. Pass a result or failure to the caller only
while it still needs the answer.

## Main files

[The wait](until-aborted.ts) detaches the caller on cancellation and removes
the listener when the operation finishes.

## How it connects

Clipboard feedback and diagrams use it to tie each wait to the reply on screen.

[Clipboard feedback](../reply-clipboard.store.ts) and
[diagrams](../diagram.store.ts) attach the lifetime of their current reply.
The browser can finish an operation even after the website stops waiting.

### Business logic

```mermaid
flowchart TD
  decision{"Is the reply still open?"} -->|Yes| yesPath["Pass on the result"]
  decision -->|No| noPath["Drop the result"]
```

- A result or failure is passed on only while the reply still needs it.
- The browser may still finish the copy or drawing after the website stops waiting.

## How to run or test it

Run the [cancellation tests](until-aborted.spec.ts) with the
[formatting checks](../../../../src/app/features/conversations/markdown/README.md#how-to-run-or-test-it).
Include a result that arrives after cancellation.

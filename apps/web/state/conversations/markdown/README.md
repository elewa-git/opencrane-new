# State for a formatted reply

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › State for a formatted reply

**Reading an assistant's reply**

Receive a formatted reply → **Copy code or draw a diagram** → See the result beside it

An assistant's reply may contain code to copy or a diagram to view. The message stays usable
while the browser works, and feedback appears beside the block that asked for it.

## What it is responsible for

Keep feedback beside the block that requested it. Drop later replies
when the original code has changed or the conversation closes.

## Main files

[Clipboard feedback](reply-clipboard.store.ts) follows a single copy.
The [diagram store](diagram.store.ts) offers a drawing only after the
source is complete. [Reply types](reply-display.types.ts) describe the
browser operations supplied by the view. [Keyboard focus](reply-focus.store.ts)
returns to the transcript if a focused private reply disappears.

## How it connects

The [message component](../../../src/app/features/conversations/markdown/README.md)
supplies the text and asks the browser to copy or draw. Both operations
use the same [cancellation rules](cancellation/README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Is the diagram source complete?"} -->|Yes| yesPath["Offer the drawing"]
  decision -->|No| noPath["Wait for the rest"]
```

- A diagram is offered only after its source is complete.
- Late results are dropped if the code has changed or the conversation has closed.
- Keyboard focus returns to the transcript when a focused private reply disappears.

## How to run or test it

Run the [formatting checks](../../../src/app/features/conversations/markdown/README.md#how-to-run-or-test-it).
Include closing a private reply during a copy or drawing.

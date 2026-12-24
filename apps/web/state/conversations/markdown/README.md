# State for a formatted reply

A reply may include a code sample or a diagram. The message remains usable
while the browser is copying text or preparing a drawing.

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

## How to run or test it

Run the [formatting checks](../../../src/app/features/conversations/markdown/README.md#how-to-run-or-test-it).
Include closing a private reply during a copy or drawing.

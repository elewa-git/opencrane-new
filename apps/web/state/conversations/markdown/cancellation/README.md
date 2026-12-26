# Closing a private reply

Copying code or drawing a diagram can take longer than the reply remains
on screen. Closing the reply releases the waiting code.

## What it is responsible for

Stop waiting on cancellation. Pass a result or failure to the caller only
while it still needs the answer.

## Main files

[The wait](until-aborted.ts) detaches the caller on cancellation and removes
the listener when the operation finishes.

## How it connects

[Clipboard feedback](../reply-clipboard.store.ts) and
[diagrams](../diagram.store.ts) attach the lifetime of their current reply.
The browser can finish an operation even after the website stops waiting.

## How to run or test it

Run the [cancellation tests](until-aborted.spec.ts) with the
[formatting checks](../../../../src/app/features/conversations/markdown/README.md#how-to-run-or-test-it).
Include a result that arrives after cancellation.

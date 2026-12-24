# Direct chat in the browser

A link can open an existing conversation. The screen keeps that link in
step with the member’s selection while showing names and message times.

## What it is responsible for

Keep the selected chat in the address, label the messages and handle
browser controls. Let the page store decide which conversation is available.

## Main files

[Addresses](direct-chat-address.ts) read and replace the selection.
[Display helpers](direct-chat-display.ts) label authors and guide keyboard
focus and scrolling.

## How it connects

The [conversation screen](../direct-chat.component.ts) supplies the
selected rows and [colleague names](../../../../../../state/conversations/direct/participants/colleague-lookup.ts).
Only the host page starts a request.

## How to run or test it

Run the [screen checks](../README.md#how-to-run-or-test-it).
Try opening a saved link and then choosing another conversation.

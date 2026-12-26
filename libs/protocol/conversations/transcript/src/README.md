# Conversation change names

The browser needs to identify each kind of saved row it can display.

## What it is responsible for

Name the receipts, message and file changes, turn outcomes and tool reports.

## Main files

[Conversation events](conversation-event.ts) define `ConversationEvent`.

## How it connects

[Web state](../../../../../apps/web/state/conversations/README.md) checks receipts
and assembles visible messages. No Angular code runs in this package.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

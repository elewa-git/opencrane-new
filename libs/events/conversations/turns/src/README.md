# Turn validators

Check the fields saved when an assistant works on a conversation.

## What it is responsible for

Validate the records used to reconstruct the turn and its messages.
The caller decides whether the turn can start or continue.

## Main files

- [Shared fields](fields.ts) names the turn, its status, execution limits and message formats.
- [Lifecycle](lifecycle.ts) checks starts, interruptions and outcomes.
- [Messages](messages.ts) checks reply text and reasoning summaries.
- [Stop requests](turn-stop.ts) checks the requester or the budget reference.

## How it connects

[Shared fields](../../../fields/README.md) supplies identifiers and failure codes.
[Conversation text](../../prose/README.md) limits the saved words.
The [registry](../../../main/src/registry.ts) associates each check with an event.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

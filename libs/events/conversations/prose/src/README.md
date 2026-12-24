# Checking conversation text

Keep the limits for a message consistent when it is saved and read.

## What it is responsible for

Check one string or read the utterance from a saved record.
The caller selects the conversation and checks access.

## Main files

[Text checks](prose.ts) limit length and extract the utterance.

## How it connects

[Fields](../../../fields/src/storage-safe-text.ts) checks whether the text
can be stored. [Conversation history](../../../../conversations/main/src/turns/history/turn-context.ts)
uses the result when preparing a turn.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).

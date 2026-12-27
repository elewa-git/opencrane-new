# Checking conversation text

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Conversation text](../README.md) › Checking conversation text

**Checking conversation text**

Check conversation access → **Validate or extract text** → Prepare next turn

A message accepted when saved should not fail its checks when an assistant's next turn needs
it. Using the same limits for message text in both places prevents that mismatch. If the
limits differed, a saved message could be refused later and the assistant could miss what
someone wrote.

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

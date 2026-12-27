# Conversation text examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Conversation text](../README.md) › Conversation text examples

**Verifying conversation text checks**

Supply sample records → **Compare the returned text** → Refuse invalid or oversized values

A reader must get back exactly the text that was saved, even when the event carries other
fields. These tests check that spaces are kept and that invalid characters, non-text values
and messages over the limit are refused. They would also catch a length limit that counts
some Unicode characters differently from the saved text.

## What it is responsible for

Keep the exact text, including whitespace. Reject invalid characters,
non-text values and messages that exceed the limit.

## Main files

[Reader examples](prose.test.ts) include supplementary Unicode characters
so the limit covers the same number of Unicode code points as the saved text.

## How it connects

The examples use the [text validator](../src/prose.ts). They do not
start a database or need a running Computer.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).

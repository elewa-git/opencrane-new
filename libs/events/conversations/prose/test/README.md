# Conversation text examples

Check what a reader gets from an event that also carries other fields.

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

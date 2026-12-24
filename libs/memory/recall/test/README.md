# Checking a saved Memory turn

These tests tell a damaged record apart from a turn with no references.

## What it is responsible for

Verify the writer, the conversation and the turn before an assistant’s
saved facts can be used. Keep the event defaults for older records.

## Main files

[recorded-context.test.ts](recorded-context.test.ts) checks valid input,
a different writer or conversation, incomplete data and broken JSON.

## How it connects

[Recall](../README.md) uses the [Events](../../../events/main/README.md)
contract. The tests use its example and need no database or live computer.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm test -- libs/memory/recall/test
```

# Conversation source

These operations use saved events to prepare a conversation for its next turn.

## What it is responsible for

Keep private and shared history separate when choosing what an assistant can see.

## Main files

- [index.ts](index.ts) lists the operations available from the package root.
- [Participation](participation/README.md) checks current access and earlier joins.
- [Sessions](sessions/README.md) selects earlier exchanges.
- [Turns](turns/README.md) reads saved facts and orders competing writes.

## How it connects

The server imports `@opencrane/conversations` and its
[public entry points](../README.robot.md).

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).

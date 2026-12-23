# Side conversations

A child is a side conversation that starts from a message in another conversation.

## What it is responsible for

Check whether the saved activation matches the request and its first input.

## Main files

- [child-hold.ts](child-hold.ts) tells the server when to keep the first input waiting.

## How it connects

The [server](../../../../../apps/server/src/chat/README.md) still asks the models
process for permission before the assistant starts work.

## How to run or test it

Follow the [package checks](../../../README.md#how-to-run-or-test-it).

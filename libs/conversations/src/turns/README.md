# Conversation turns

A turn starts with a message and includes the assistant's work on that message.

## What it is responsible for

Check what happened to a turn and recover a spending refusal after a restart.

## Main files

- [budget-refusal.ts](budget-refusal.ts) saves the refusal and checks retries.
- [child-access.ts](child-access.ts) checks access inherited from a parent conversation.
- [Children](children/README.md) checks when a side conversation can start.
- [History](history/README.md) reads saved facts and checks list pages.
- [Messages](messages/README.md) saves messages and gives Stop priority over waiting reports.

## How it connects

The [server](../../../../apps/server/src/chat/README.md) supplies the event store
and the identity of the turn or computer.

## How to run or test it

Follow the [package checks](../../README.md#how-to-run-or-test-it).

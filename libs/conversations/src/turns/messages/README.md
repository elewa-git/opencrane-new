# Chat messages

A person can stop a reply while the computer is reporting progress.

## What it is responsible for

Keep a Stop request ahead of reports that have yet to start saving.

## Main files

- [write-priority.ts](write-priority.ts) tracks pending writes by store and conversation.

## How it connects

The [server](../../../../../apps/server/src/chat/README.md) supplies the operation
that saves each report or Stop request.

## How to run or test it

Follow the [package checks](../../../README.md#how-to-run-or-test-it).

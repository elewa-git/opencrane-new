# Chat messages

A person can stop a reply while the computer is reporting progress.

## What it is responsible for

Check new messages and repeated requests. Keep Stop ahead of waiting reports.

## Main files

- [commands.ts](commands.ts) checks the sender, attachments and saved results.
- [write-priority.ts](write-priority.ts) tracks pending writes by store and conversation.

## How it connects

The [server](../../../../../apps/server/src/chat/README.md) uses
`@opencrane/conversations/commands` for messages and history. It supplies the
operation that saves each report or Stop request.

## How to run or test it

Follow the [package checks](../../../README.md#how-to-run-or-test-it).

# Conversation identities

Check whether a saved change belongs to the conversation and member it names.

## What it is responsible for

Keep earlier conversation subjects readable. Require the exact conversation ID
on a participation record. An archive or read choice must come from its owner.

## Main files

[Identity cases](identity.test.ts) exercise current and earlier subjects, incomplete
records, commands without a member and attempts to record another person's choice.

## How it connects

The tests call the [subject checks](../src/conversation.ts) in memory.
[Membership tests](../../membership/test/README.md) check the archive and read fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/conversations/main/test`.
The [package guide](../README.md) links the related checks.

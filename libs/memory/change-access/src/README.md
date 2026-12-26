# Checking a proposed change

Check who can supply a source or change an existing fact in a Memory scope.

## What it is responsible for

Return once permission has been checked or raise the refusal or read error.
The [write commands](../../changes/src/README.md) decide what to append.

## Main files

- [Sources](sources.ts) matches a statement to its author and command, or
  asks History to check access to a chat message.
- [Authority](change-authority.ts) checks membership and verifies a change
  within the caller’s deadline.
- [Contracts](change-authority.types.ts) bind the saved facts and the
  assistant’s turn to the permission check.

## How it connects

[People](../../../people/README.md) reads membership. [Memory history](../../history/README.md)
checks source messages. The caller supplies the event store and the original
permission check.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) and the
[refusal examples](../test/README.md).

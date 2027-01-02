# Checking a proposed change

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Permission to change Memory](../README.md) › Checking a proposed change

**Changing a remembered fact**

Receive the proposed change → **Check its source and authority** → Let the write command decide

Before a fact is saved or changed, the write command needs to know where it came from and
whether the requester may make the change. This source folder checks a statement against its
author, or asks History whether a chat message is still open to the requester. It also
checks membership and authority within the caller's deadline.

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

### Business logic

- The checks return only after permission has been checked, and otherwise raise the refusal
  or read error to the write command.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) and the
[refusal examples](../test/README.md).

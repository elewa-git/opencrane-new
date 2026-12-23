# Retrying a Memory command

These tests check which saved change belongs to a request after a missing reply.

## What it is responsible for

Keep a person's command separate from an agent's command with the same id.
Check the remaining events within the original deadline. Refuse damaged
recovery files before deciding whether it is safe to retry.

## Main files

- [command-history.test.ts](command-history.test.ts) checks event positions,
  requesters, silo boundaries and the command reference.
- [journal.test.ts](journal.test.ts) checks the values written by earlier
  versions and the result of reading incomplete files.

## How it connects

The tests supply saved event envelopes and a temporary private directory.
[Server tests](../../../../apps/server/test/memory.test.ts) also cover
recovery with the event store and database running.

## How to run or test it

Run from the repository root. These tests do not start any services.

```sh
nice -n 10 npm test -- libs/memory/changes/test
```

# Retrying a Memory command

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Recovering an interrupted Memory command](../README.md) › Retrying a Memory command

**Testing recovery after a lost reply**

Create saved events and attempt files → **Check who can recover them** → Reject damaged files before a retry

A retry should lead back to the right person's original result, even after a restart. These
tests check requesters, silo boundaries, event positions, deadlines and files written by
earlier versions. A failure could mean that an assistant can claim a person's receipt, or
that a damaged or incomplete file is trusted when deciding whether to retry.

## What it is responsible for

Keep a person’s command separate from an assistant’s command with the same id.
Check the remaining events within the original deadline. Reject damaged
recovery files before deciding whether it is safe to retry.

## Main files

- [Command history](command-history.test.ts) checks event positions,
  requesters, silo boundaries and the command reference.
- [Journal](journal.test.ts) checks the values written by earlier versions
  and the result of reading incomplete files.

## How it connects

The tests supply event rows and temporary files to the [reader](../src/README.md).
[Server tests](../../../../apps/server/test/memory/changes/README.md) also
exercise the full request with the database and event store running.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/memory/command-recovery/test
```
